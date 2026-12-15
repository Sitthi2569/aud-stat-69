// ระบบสถิติการมาเรียน ปีการศึกษา 2569 โรงเรียนอนุบาลอุดรธานี สพป.อุดรธานี เขต 1
// ผู้พัฒนาเว็บ: นายสิทธิ แก้วรอด  —  Supabase Edge Function (API เดียวทุกคำสั่ง)
import { createClient } from "npm:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const LEVELS = ["อ.2", "อ.3", "ป.1", "ป.2", "ป.3", "ป.4", "ป.5", "ป.6"];
const LEVEL_NAMES: Record<string, string> = { "อ.2": "อนุบาลปีที่ 2", "อ.3": "อนุบาลปีที่ 3", "ป.1": "ประถมศึกษาปีที่ 1", "ป.2": "ประถมศึกษาปีที่ 2", "ป.3": "ประถมศึกษาปีที่ 3", "ป.4": "ประถมศึกษาปีที่ 4", "ป.5": "ประถมศึกษาปีที่ 5", "ป.6": "ประถมศึกษาปีที่ 6" };
const ROLES: Record<string, string> = { admin: "ผู้ดูแลระบบ", teacher: "ครูประจำชั้น", executive: "ผู้บริหาร" };
const DEFAULT_REPORTERS: Record<string, string> = {
  school_reporter_name: "นางอัมภาภรณ์ ฟักทองพรรณ", school_reporter_position: "หัวหน้างานบริหารทั่วไป",
  "level_head_อ.2": "นางนิสา บุตรอุดม", "level_head_อ.3": "นางจารุวรรณ สมพะยอม", "level_head_ป.1": "นางวรรณพร ไมยะปัน", "level_head_ป.2": "นางดรุณี โพธิ์ชัยแก้ว",
  "level_head_ป.3": "นางวิไลลักษณ์ บาทชารี", "level_head_ป.4": "นายคมสัน เอียการนา", "level_head_ป.5": "นางลัดดาวัลย์ ชำนาญจันทร์", "level_head_ป.6": "นางอุสาห์ มาชัย",
};
const SESSION_DAYS = 7;

class AppError extends Error {}
const fail = (m: string): never => { throw new AppError(m); };
// deno-lint-ignore no-explicit-any
type Any = any;

/* ---------- ตัวช่วย ---------- */
const str = (v: unknown) => String(v ?? "").trim();
const nm = (v: unknown) => str(v).replace(/\s+/g, " ");
const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);
const bkk = () => new Date(Date.now() + 7 * 3600e3);
const today = () => bkk().toISOString().slice(0, 10);
const nowStr = () => bkk().toISOString().replace("T", " ").slice(0, 19);
const fmtTs = (t: string | null) => t ? new Date(new Date(t).getTime() + 7 * 3600e3).toISOString().replace("T", " ").slice(0, 19) : "";
const toUTC = (d: string) => { const p = d.split("-"); return Date.UTC(+p[0], +p[1] - 1, +p[2]); };
const fromUTC = (t: number) => new Date(t).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => fromUTC(toUTC(d) + n * 864e5);
const dow = (d: string) => new Date(toUTC(d)).getUTCDay();
const monthEnd = (m: string) => addDays(addDays(m + "-01", 32).slice(0, 7) + "-01", -1);
const pct = (a: number, b: number) => b ? Math.round(a * 1000 / b) / 10 : null;

async function q<T = Any>(p: PromiseLike<{ data: T | null; error: Any }>): Promise<T> {
  const { data, error } = await p;
  if (error) fail("ฐานข้อมูล: " + error.message);
  return data as T;
}
async function fetchAll(build: () => Any): Promise<Any[]> {
  const out: Any[] = [];
  for (let from = 0; ; from += 1000) {
    const rows = await q<Any[]>(build().range(from, from + 999));
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}
async function log(u: Any, action: string, detail = "") {
  await db.from("logs").insert({ user_name: u ? u.name : "-", action, detail });
}

/* ---------- ข้อมูลหลัก ---------- */
async function settings(): Promise<Record<string, string>> {
  const o: Record<string, string> = { ...DEFAULT_REPORTERS };
  (await q<Any[]>(db.from("settings").select("key,value"))).forEach((r) => o[r.key] = str(r.value));
  return o;
}
async function holidays(): Promise<Record<string, string>> {
  const m: Record<string, string> = {};
  (await q<Any[]>(db.from("holidays").select("date,name").order("date"))).forEach((r) => m[r.date] = r.name || "วันหยุด");
  return m;
}
async function classes() {
  const c = (await q<Any[]>(db.from("classes").select("*"))).map((r) => ({ classId: r.class_id, level: r.level, room: r.room, program: r.program || "", teacher: r.teacher || "", coTeachers: r.co_teachers || "", sortOrder: r.sort_order ?? 999 }));
  c.sort((a, b) => (LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level)) || (a.room - b.room));
  return c;
}
const mapStu = (r: Any) => ({ studentId: r.student_id, classId: r.class_id, level: r.level, room: r.room, no: r.no, gender: r.gender, prefix: r.prefix || "", firstName: r.first_name || "", lastName: r.last_name || "", status: r.status, note: r.note || "" });
async function classStudents(cid: string, all = false) {
  let b = db.from("students").select("*").eq("class_id", cid);
  if (!all) b = b.eq("status", "active");
  return (await q<Any[]>(b.order("no"))).map(mapStu);
}
async function counts() {
  const m: Record<string, { male: number; female: number; total: number }> = {};
  (await q<Any[]>(db.from("class_counts").select("*"))).forEach((r) => m[r.class_id] = r);
  return m;
}
const mapUser = (r: Any) => ({ userId: r.user_id, name: r.name, role: r.role, classes: r.classes || [], position: r.position || "", passwordHash: r.password_hash || "", salt: r.salt || "", active: r.active, lastLogin: fmtTs(r.last_login) });
async function users() { return (await q<Any[]>(db.from("app_users").select("*").order("user_id"))).map(mapUser); }
function schoolDays(start: string, end: string, hol: Record<string, string>) {
  const out: string[] = [];
  if (!isDate(start) || !isDate(end)) return out;
  for (let d = start, i = 0; d <= end && i < 800; d = addDays(d, 1), i++) { const w = dow(d); if (w !== 0 && w !== 6 && !hol[d]) out.push(d); }
  return out;
}
function reporters(s: Record<string, string>) {
  const lv: Record<string, Any> = {};
  LEVELS.forEach((l) => lv[l] = { name: nm(s["level_head_" + l]), position: "หัวหน้าสายชั้น" + LEVEL_NAMES[l] });
  return { school: { name: nm(s.school_reporter_name), position: nm(s.school_reporter_position) || "หัวหน้างานบริหารทั่วไป" }, levels: lv };
}
const sumRows = (arr: Any[]) => {
  const o: Any = { present: 0, late: 0, sick: 0, personal: 0, absent: 0, total: 0 };
  arr.forEach((a) => { for (const k of ["present", "late", "sick", "personal", "absent", "total"]) o[k] += Number(a[k]) || 0; });
  o.pct = pct(o.present + o.late, o.total);
  return o;
};

/* ---------- ยืนยันตัวตน ---------- */
async function sha(s: string) {
  const b = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  return Array.from(b).map((x) => x.toString(16).padStart(2, "0")).join("");
}
const pubUser = (u: Any) => ({ userId: u.userId, name: u.name, role: u.role, roleName: ROLES[u.role] || u.role, position: u.position, classes: u.classes, canCheckAll: u.role === "admin", viewAll: u.role === "admin" || u.role === "executive", mustChange: !u.passwordHash });
async function login(p: Any) {
  const name = nm(p.name), pw = str(p.password);
  if (!name || !pw) fail("กรุณากรอกชื่อและรหัสผ่าน");
  let r = await q<Any[]>(db.from("app_users").select("*").eq("name", name));
  if (!r.length) r = await q<Any[]>(db.from("app_users").select("*").eq("user_id", name.toUpperCase()));
  const u = r[0] ? mapUser(r[0]) : null;
  if (!u || !u.active) fail("ไม่พบผู้ใช้งานนี้ หรือบัญชีถูกปิดใช้งาน");
  const ok = u!.passwordHash ? await sha(u!.salt + "|" + pw) === u!.passwordHash : pw === ((await settings()).default_password || "1234");
  if (!ok) fail("รหัสผ่านไม่ถูกต้อง");
  const token = crypto.randomUUID() + crypto.randomUUID().slice(0, 8);
  await q(db.from("sessions").insert({ token, user_id: u!.userId, expires_at: new Date(Date.now() + SESSION_DAYS * 864e5).toISOString() }));
  await db.from("app_users").update({ last_login: new Date().toISOString() }).eq("user_id", u!.userId);
  await db.from("sessions").delete().lt("expires_at", new Date().toISOString());
  return { token, user: pubUser(u) };
}
async function auth(token: string) {
  if (!token) fail("SESSION_EXPIRED");
  const s = await q<Any[]>(db.from("sessions").select("user_id,expires_at").eq("token", token));
  if (!s[0] || new Date(s[0].expires_at) < new Date()) fail("SESSION_EXPIRED");
  const r = await q<Any[]>(db.from("app_users").select("*").eq("user_id", s[0].user_id));
  const u = r[0] ? mapUser(r[0]) : null;
  if (!u || !u.active) fail("SESSION_EXPIRED");
  if (new Date(s[0].expires_at).getTime() - Date.now() < (SESSION_DAYS - 1) * 864e5)
    await db.from("sessions").update({ expires_at: new Date(Date.now() + SESSION_DAYS * 864e5).toISOString() }).eq("token", token);
  return u!;
}
const canView = (u: Any, cid: string) => u.role === "admin" || u.role === "executive" || u.classes.includes(cid);
const canEdit = (u: Any, cid: string) => u.role === "admin" || (u.role === "teacher" && u.classes.includes(cid));

/* ---------- คำสั่ง ---------- */
async function publicInfo() {
  const s = await settings();
  const names = (await q<Any[]>(db.from("app_users").select("name").eq("active", true))).map((r) => r.name).sort((a: string, b: string) => a.localeCompare(b, "th"));
  return { settings: { school_name: s.school_name, area_name: s.area_name, system_name: s.system_name, academic_year: s.academic_year, semester: s.semester }, names };
}
async function bootstrap(u: Any) {
  const [s, cls, cnt, hol] = await Promise.all([settings(), classes(), counts(), holidays()]);
  const safe: Record<string, string> = {};
  Object.keys(s).forEach((k) => { if (k !== "default_password" || u.role === "admin") safe[k] = s[k]; });
  return {
    user: pubUser(u), settings: safe, levels: LEVELS, levelNames: LEVEL_NAMES, today: today(),
    classes: cls.map((c) => { const n = cnt[c.classId] || { male: 0, female: 0, total: 0 }; return { ...c, male: n.male, female: n.female, total: n.total }; }),
    holidays: Object.keys(hol).map((d) => ({ date: d, name: hol[d] })),
    schoolDays: schoolDays(s.term_start, s.term_end, hol),
  };
}
async function changePassword(u: Any, p: Any) {
  const oldOk = u.passwordHash ? await sha(u.salt + "|" + str(p.old)) === u.passwordHash : str(p.old) === ((await settings()).default_password || "1234");
  if (!oldOk) fail("รหัสผ่านเดิมไม่ถูกต้อง");
  const n = str(p.nw);
  if (n.length < 4) fail("รหัสผ่านใหม่ต้องมีอย่างน้อย 4 ตัวอักษร");
  const salt = crypto.randomUUID().slice(0, 8);
  await q(db.from("app_users").update({ password_hash: await sha(salt + "|" + n), salt }).eq("user_id", u.userId));
  await log(u, "เปลี่ยนรหัสผ่าน");
  return true;
}
function dayInfo(d: string, s: Record<string, string>, hol: Record<string, string>) {
  const w = dow(d);
  return { weekend: w === 0 || w === 6, holiday: hol[d] || "", inTerm: d >= s.term_start && d <= s.term_end, future: d > today() };
}
async function roster(u: Any, p: Any) {
  const cid = str(p.classId), date = str(p.date) || today();
  if (!isDate(date)) fail("วันที่ไม่ถูกต้อง");
  if (!canView(u, cid)) fail("คุณไม่มีสิทธิ์ดูห้อง " + cid);
  const [s, hol, cls] = await Promise.all([settings(), holidays(), classes()]);
  const c = cls.find((x) => x.classId === cid) || fail("ไม่พบห้อง " + cid);
  const month = date.slice(0, 7);
  const [stu, monthRecs, rec] = await Promise.all([
    classStudents(cid),
    q<Any[]>(db.from("attendance").select("date,present,late,absent,total").eq("class_id", cid).gte("date", month + "-01").lte("date", monthEnd(month))),
    q<Any[]>(db.from("attendance").select("data,recorded_by,updated_at").eq("class_id", cid).eq("date", date)),
  ]);
  const recorded: Record<string, Any> = {};
  monthRecs.forEach((a) => recorded[a.date] = { pct: pct(a.present + a.late, a.total) ?? 0, absent: a.absent });
  return {
    cls: c, date, recorded, canEdit: canEdit(u, cid), dayInfo: dayInfo(date, s, hol),
    students: stu.map((x) => ({ id: x.studentId, no: x.no, gender: x.gender, name: x.prefix + x.firstName + " " + x.lastName, first: x.firstName, last: x.lastName, prefix: x.prefix })),
    record: rec[0] ? { data: rec[0].data, recordedBy: rec[0].recorded_by, updatedAt: fmtTs(rec[0].updated_at) } : null,
  };
}
async function save(u: Any, p: Any) {
  const cid = str(p.classId), date = str(p.date), data = p.data || {};
  if (!isDate(date)) fail("วันที่ไม่ถูกต้อง");
  if (!canEdit(u, cid)) fail("คุณไม่มีสิทธิ์เช็คชื่อห้อง " + cid);
  const [s, hol, cls] = await Promise.all([settings(), holidays(), classes()]);
  const info = dayInfo(date, s, hol);
  if (info.future) fail("ไม่สามารถบันทึกล่วงหน้าได้");
  if (u.role !== "admin") {
    const lim = Number(s.allow_backdate_days || 7);
    if (date < addDays(today(), -lim)) fail("บันทึกย้อนหลังได้ไม่เกิน " + lim + " วัน (ติดต่อผู้ดูแลระบบ)");
    if (info.weekend || info.holiday) fail("วันนี้เป็นวันหยุด ไม่ต้องเช็คชื่อ");
  }
  const c = cls.find((x) => x.classId === cid) || fail("ไม่พบห้อง " + cid);
  const stu = await classStudents(cid);
  const clean: Record<string, number> = {}, n = [0, 0, 0, 0, 0, 0];
  stu.forEach((x) => {
    const v = Number(data[x.studentId]);
    if (!(v >= 1 && v <= 5)) fail("ยังเช็คชื่อไม่ครบ: เลขที่ " + x.no + " " + x.firstName);
    clean[x.studentId] = v; n[v]++;
  });
  const ex = await q<Any[]>(db.from("attendance").select("date").eq("class_id", cid).eq("date", date));
  await q(db.from("attendance").upsert({ date, class_id: cid, level: c.level, present: n[1], late: n[2], sick: n[3], personal: n[4], absent: n[5], total: stu.length, data: clean, recorded_by: u.name, updated_at: new Date().toISOString() }));
  await log(u, ex.length ? "แก้ไขการเช็คชื่อ" : "เช็คชื่อ", `${cid} ${date} มา${n[1]} สาย${n[2]} ป่วย${n[3]} กิจ${n[4]} ขาด${n[5]}`);
  return { present: n[1], late: n[2], sick: n[3], personal: n[4], absent: n[5], total: stu.length, updated: ex.length > 0 };
}
async function absentees(u: Any, start: string, end: string, level: string | null, threshold: number, limit: number) {
  const classesFilter = u.role === "teacher" ? u.classes : null;
  if (classesFilter && !classesFilter.length) return { threshold, count: 0, list: [] };
  const rows = await q<Any[]>(db.rpc("att_absentees", { p_start: start, p_end: end, p_level: level, p_classes: classesFilter, p_threshold: threshold }));
  const list = rows.map((r) => ({ id: r.student_id, name: r.name, classId: r.class_id, no: r.no ?? "", late: r.late, sick: r.sick, personal: r.personal, absent: r.absent, lastAbsent: r.last_absent || "" }));
  return { threshold, count: list.length, list: limit ? list.slice(0, limit) : list };
}
async function dashboard(u: Any, p: Any) {
  const [s, hol, cls, cnt] = await Promise.all([settings(), holidays(), classes(), counts()]);
  const date = str(p.date) || today(), month = str(p.month) || date.slice(0, 7);
  let mStart = month + "-01", mEnd = monthEnd(month);
  if (s.term_start && mStart < s.term_start) mStart = s.term_start;
  if (s.term_end && mEnd > s.term_end) mEnd = s.term_end;
  const termEnd = date < s.term_end ? date : s.term_end;
  const [dayRows, byDate, monthByClass, termByClass] = await Promise.all([
    q<Any[]>(db.from("attendance").select("class_id,present,late,sick,personal,absent,total,recorded_by,updated_at").eq("date", date)),
    q<Any[]>(db.rpc("att_by_date", { p_start: month + "-01", p_end: monthEnd(month) })),
    q<Any[]>(db.rpc("att_by_class", { p_start: month + "-01", p_end: monthEnd(month) })),
    q<Any[]>(db.rpc("att_by_class", { p_start: s.term_start || "2000-01-01", p_end: "2999-12-31" })),
  ]);
  const dayRecs: Record<string, Any> = {}; dayRows.forEach((a) => dayRecs[a.class_id] = a);
  const classDay = cls.map((c) => {
    const a = dayRecs[c.classId];
    return { classId: c.classId, level: c.level, teacher: c.teacher, students: (cnt[c.classId] || { total: 0 }).total, rec: a ? { present: a.present, late: a.late, sick: a.sick, personal: a.personal, absent: a.absent, total: a.total, recordedBy: a.recorded_by, updatedAt: fmtTs(a.updated_at) } : null };
  });
  const levelDay = LEVELS.map((l) => {
    const xs = classDay.filter((x) => x.level === l), done = xs.filter((x) => x.rec);
    return { ...sumRows(done.map((x) => x.rec)), level: l, classes: xs.length, checked: done.length, students: xs.reduce((t, x) => t + x.students, 0) };
  });
  const tdy = today(), bd: Record<string, Any> = {}; byDate.forEach((r) => bd[r.date] = r);
  const days = schoolDays(mStart, mEnd, hol);
  const series = days.filter((d) => d <= tdy).map((d) => { const r = bd[d]; return { ...sumRows(r ? [r] : []), date: d, checked: r ? r.classes : 0 }; });
  const levelMonth = LEVELS.map((l) => ({ ...sumRows(monthByClass.filter((r) => r.level === l)), level: l }));
  const totalStudents = Object.values(cnt).reduce((t, c) => t + c.total, 0), male = Object.values(cnt).reduce((t, c) => t + c.male, 0);
  const abs = p.absScope === "month"
    ? await absentees(u, month + "-01", monthEnd(month), null, Number(s.absent_threshold || 3), 30)
    : await absentees(u, s.term_start || "2000-01-01", date, null, Number(s.absent_threshold || 3), 30);
  return {
    date, month, dayInfo: dayInfo(date, s, hol), totalStudents, totalClasses: cls.length, male,
    day: { total: sumRows(classDay.filter((x) => x.rec).map((x) => x.rec)), checked: classDay.filter((x) => x.rec).length, classes: classDay, levels: levelDay },
    monthly: { series, total: sumRows(monthByClass), levels: levelMonth, schoolDays: days.length },
    term: { total: sumRows(termByClass), schoolDaysSoFar: schoolDays(s.term_start, termEnd, hol).length },
    absentees: abs,
  };
}
async function studentHistory(u: Any, p: Any) {
  const r = await q<Any[]>(db.from("students").select("*").eq("student_id", str(p.studentId)));
  if (!r[0]) fail("ไม่พบนักเรียน");
  const st = mapStu(r[0]);
  if (!canView(u, st.classId)) fail("ไม่มีสิทธิ์");
  const h = await q<Any[]>(db.rpc("student_history", { p_sid: st.studentId }));
  return { student: st, history: h.map((x) => ({ date: x.date, status: x.status })) };
}
async function report(u: Any, p: Any) {
  const [s, hol, cls, cnt] = await Promise.all([settings(), holidays(), classes(), counts()]);
  const t = p.type, lvl = p.level || "all", inLevel = (c: Any) => lvl === "all" || c.level === lvl;
  const head = { school: s.school_name, area: s.area_name, year: s.academic_year, semester: s.semester, director: s.director_name, reporters: reporters(s) };
  const c0 = { male: 0, female: 0, total: 0 };
  if (t === "daily") {
    const date = str(p.date) || today();
    const [recs, gen] = await Promise.all([
      q<Any[]>(db.from("attendance").select("class_id,late,sick,personal,absent").eq("date", date)),
      q<Any[]>(db.rpc("att_day_gender", { p_date: date })),
    ]);
    const R: Record<string, Any> = {}, G: Record<string, Any> = {};
    recs.forEach((a) => R[a.class_id] = a); gen.forEach((g) => G[g.class_id] = g);
    const rows = cls.filter(inLevel).map((c) => {
      const a = R[c.classId], n = cnt[c.classId] || c0, g = G[c.classId] || { pm: 0, pf: 0 };
      return { classId: c.classId, level: c.level, teacher: c.teacher, m: n.male, f: n.female, t: n.total, checked: !!a, pm: a ? g.pm : 0, pf: a ? g.pf : 0, late: a ? a.late : 0, sick: a ? a.sick : 0, personal: a ? a.personal : 0, absent: a ? a.absent : 0 };
    });
    return { type: t, head, date, dayInfo: dayInfo(date, s, hol), level: lvl, rows };
  }
  if (t === "range") {
    const st = str(p.start) || s.term_start, en = str(p.end) || today();
    const m: Record<string, Any> = {};
    (await q<Any[]>(db.rpc("att_by_class", { p_start: st, p_end: en }))).forEach((r) => m[r.class_id] = r);
    const rows = cls.filter(inLevel).map((c) => {
      const r = m[c.classId];
      return { ...sumRows(r ? [r] : []), classId: c.classId, level: c.level, teacher: c.teacher, students: (cnt[c.classId] || c0).total, daysRecorded: r ? r.days : 0 };
    });
    return { type: t, head, start: st, end: en, schoolDays: schoolDays(st, en, hol).length, level: lvl, rows };
  }
  if (t === "classGrid") {
    const cid = str(p.classId), month = str(p.month) || today().slice(0, 7);
    if (!canView(u, cid)) fail("ไม่มีสิทธิ์ดูห้องนี้");
    const c = cls.find((x) => x.classId === cid) || fail("ไม่พบห้อง");
    const ms = month + "-01", me = monthEnd(month);
    const dd = schoolDays(ms < s.term_start ? s.term_start : ms, me > s.term_end ? s.term_end : me, hol);
    const [recs, stu] = await Promise.all([q<Any[]>(db.from("attendance").select("date,data").eq("class_id", cid).gte("date", ms).lte("date", me)), classStudents(cid)]);
    const map: Record<string, Any> = {}; recs.forEach((a) => map[a.date] = a.data);
    return {
      type: t, head, cls: c, month, days: dd, recordedDays: dd.filter((d) => map[d]).length,
      students: stu.map((x) => ({ no: x.no, id: x.studentId, name: x.prefix + x.firstName + " " + x.lastName, marks: dd.map((d) => map[d] ? (map[d][x.studentId] || 0) : 0) })),
    };
  }
  if (t === "absent") {
    const st = str(p.start) || s.term_start, en = str(p.end) || today();
    const ab = await absentees(u, st, en, lvl === "all" ? null : lvl, Number(p.threshold || s.absent_threshold || 3), 0);
    ab.list.forEach((o: Any) => { const c = cls.find((x) => x.classId === o.classId); o.teacher = c ? c.teacher : ""; });
    return { type: t, head, start: st, end: en, level: lvl, data: ab };
  }
  fail("ไม่รู้จักชนิดรายงาน");
}

/* ---------- ผู้ดูแลระบบ ---------- */
async function userSave(u: Any, p: Any) {
  const name = nm(p.name); if (!name) fail("กรุณากรอกชื่อ");
  const all = await users(), ex = p.userId ? all.find((x) => x.userId === p.userId) : null;
  if (all.some((x) => x.name === name && (!ex || x.userId !== ex.userId))) fail("ชื่อนี้มีอยู่แล้ว");
  const valid = (await classes()).map((c) => c.classId);
  const cl = (Array.isArray(p.classes) ? p.classes : str(p.classes).split(/[,\s]+/)).filter((c: string) => c && valid.includes(c));
  const role = ROLES[p.role] ? p.role : "teacher";
  const id = ex ? ex.userId : "U" + String(all.reduce((m, x) => Math.max(m, parseInt(x.userId.replace(/\D/g, ""), 10) || 0), 0) + 1).padStart(3, "0");
  await q(db.from("app_users").upsert({ user_id: id, name, role, classes: cl, position: str(p.position), active: p.active !== false }));
  await log(u, ex ? "แก้ไขผู้ใช้" : "เพิ่มผู้ใช้", `${name} [${role}] ${cl.join(",")}`);
  return id;
}
async function classSave(u: Any, p: Any) {
  let cid = str(p.classId);
  const lvl = str(p.level), room = Number(p.room);
  if (!cid) { if (!LEVELS.includes(lvl) || !room) fail("กรุณาเลือกระดับชั้นและห้อง"); cid = lvl + "/" + room; }
  const ex = (await classes()).find((c) => c.classId === cid);
  if (p.isNew && ex) fail("มีห้อง " + cid + " อยู่แล้ว");
  const [L, R] = cid.split("/");
  await q(db.from("classes").upsert({ class_id: cid, level: L, room: Number(R), program: str(p.program), teacher: nm(p.teacher), co_teachers: nm(p.coTeachers), sort_order: ex ? ex.sortOrder : 999 }));
  if (p.syncUsers) {
    const names = [nm(p.teacher), ...str(p.coTeachers).split(",").map(nm)].filter(Boolean);
    for (const x of await users()) if (names.includes(x.name) && !x.classes.includes(cid)) await db.from("app_users").update({ classes: [...x.classes, cid] }).eq("user_id", x.userId);
  }
  await log(u, ex ? "แก้ไขห้องเรียน" : "เพิ่มห้องเรียน", cid + " " + nm(p.teacher));
  return cid;
}
async function classDelete(u: Any, p: Any) {
  const n = await q<Any[]>(db.from("students").select("student_id").eq("class_id", p.classId).limit(1));
  if (n.length) fail("ห้องนี้ยังมีนักเรียน กรุณาย้าย/ลบนักเรียนก่อน");
  await q(db.from("classes").delete().eq("class_id", p.classId));
  await log(u, "ลบห้องเรียน", p.classId); return true;
}
async function studentSave(u: Any, p: Any) {
  const id = str(p.studentId); if (!id) fail("กรุณากรอกเลขประจำตัวนักเรียน");
  const cid = str(p.classId), c = (await classes()).find((x) => x.classId === cid) || fail("ไม่พบห้อง " + cid);
  const orig = str(p.origId) || id;
  const exR = await q<Any[]>(db.from("students").select("student_id,class_id").in("student_id", [orig, id]));
  const ex = exR.find((x) => x.student_id === orig);
  if (p.isNew && ex) fail(`เลขประจำตัว ${id} มีอยู่แล้ว (${ex.class_id})`);
  if (id !== orig && exR.some((x) => x.student_id === id)) fail("เลขประจำตัว " + id + " ซ้ำ");
  let no = Number(p.no);
  if (!no) { const mx = await q<Any[]>(db.from("students").select("no").eq("class_id", cid).order("no", { ascending: false }).limit(1)); no = (mx[0]?.no || 0) + 1; }
  const row = { student_id: id, class_id: cid, level: c.level, room: c.room, no, gender: p.gender === "ญ" ? "ญ" : "ช", prefix: str(p.prefix) || (p.gender === "ญ" ? "เด็กหญิง" : "เด็กชาย"), first_name: str(p.firstName), last_name: str(p.lastName), status: str(p.status) || "active", note: str(p.note) };
  if (ex && id !== orig) await q(db.from("students").update(row).eq("student_id", orig));
  else await q(db.from("students").upsert(row));
  await log(u, ex ? "แก้ไขนักเรียน" : "เพิ่มนักเรียน", `${id} ${row.first_name} ${cid}`);
  return id;
}
async function studentsRenumber(u: Any, p: Any) {
  const list = await classStudents(p.classId);
  list.sort((a, b) => (a.gender === b.gender ? 0 : a.gender === "ช" ? -1 : 1) || (Number(a.studentId) - Number(b.studentId)) || a.studentId.localeCompare(b.studentId));
  for (let i = 0; i < list.length; i++) if (list[i].no !== i + 1) await db.from("students").update({ no: i + 1 }).eq("student_id", list[i].studentId);
  await log(u, "เรียงเลขที่ใหม่", p.classId); return list.length;
}
async function upsertStudents(rows: Any[]) {
  for (let i = 0; i < rows.length; i += 500) await q(db.from("students").upsert(rows.slice(i, i + 500)));
}
async function studentsImport(u: Any, p: Any) {
  const cls: Record<string, Any> = {}; (await classes()).forEach((c) => cls[c.classId] = c);
  const lines = str(p.text).split(/\r?\n/).filter((l) => l.trim()), errs: string[] = [], rows: Any[] = [];
  lines.forEach((l, i) => {
    const f = l.split(/\t|,/).map(str);
    if (!/^\d+$/.test(f[0])) return;
    const c = cls[f[1]]; if (!c) { errs.push(`บรรทัด ${i + 1}: ไม่พบห้อง ${f[1]}`); return; }
    rows.push({ student_id: f[0], class_id: c.classId, level: c.level, room: c.room, no: Number(f[2]) || 0, gender: f[3] === "ญ" ? "ญ" : "ช", prefix: f[4] || (f[3] === "ญ" ? "เด็กหญิง" : "เด็กชาย"), first_name: f[5] || "", last_name: f[6] || "", status: "active", note: "" });
  });
  const exist = new Set((await fetchAll(() => db.from("students").select("student_id").order("student_id"))).map((r) => r.student_id));
  const upd = rows.filter((r) => exist.has(r.student_id)).length;
  await upsertStudents(rows);
  await log(u, "นำเข้านักเรียน", `เพิ่ม ${rows.length - upd} แก้ไข ${upd}`);
  return { added: rows.length - upd, updated: upd, errors: errs };
}
/** นำเข้าข้อมูลทั้งระบบจากไฟล์ฐานข้อมูล Excel (ชีต Classes / Users / Students / Holidays / Settings) */
async function importAll(u: Any, p: Any) {
  const part = p.part, rows: Any[] = p.rows || [], out: Any = { part, count: rows.length };
  if (part === "classes") {
    await q(db.from("classes").upsert(rows.filter((r) => r.classId).map((r) => ({ class_id: str(r.classId), level: str(r.level), room: Number(r.room), program: str(r.program), teacher: nm(r.teacher), co_teachers: nm(r.coTeachers), sort_order: Number(r.sortOrder) || 999 }))));
  } else if (part === "users") {
    const ex: Record<string, Any> = {}; (await users()).forEach((x) => ex[x.name] = x);
    let n = Math.max(0, ...Object.values(ex).map((x: Any) => parseInt(x.userId.replace(/\D/g, ""), 10) || 0));
    const up = rows.filter((r) => nm(r.name)).map((r) => {
      const name = nm(r.name), e = ex[name];
      const cl = str(r.classes).split(/[,\s]+/).filter(Boolean);
      if (e) return { user_id: e.userId, name, role: e.role === "admin" ? "admin" : (ROLES[str(r.role)] ? str(r.role) : "teacher"), classes: Array.from(new Set([...e.classes, ...cl])), position: e.position || str(r.position), active: e.active };
      return { user_id: "U" + String(++n).padStart(3, "0"), name, role: ROLES[str(r.role)] ? str(r.role) : "teacher", classes: cl, position: str(r.position), active: str(r.active).toUpperCase() !== "FALSE" };
    });
    await q(db.from("app_users").upsert(up));
  } else if (part === "students") {
    await upsertStudents(rows.filter((r) => r.studentId && r.classId).map((r) => ({ student_id: str(r.studentId), class_id: str(r.classId), level: str(r.level), room: Number(r.room), no: Number(r.no) || 0, gender: str(r.gender) === "ญ" ? "ญ" : "ช", prefix: str(r.prefix), first_name: str(r.firstName), last_name: str(r.lastName), status: str(r.status) || "active", note: str(r.note) })));
  } else if (part === "holidays") {
    const h = rows.filter((r) => isDate(str(r.date)));
    if (h.length) await q(db.from("holidays").upsert(h.map((r) => ({ date: str(r.date), name: str(r.name) }))));
  } else if (part === "settings") {
    const sv = rows.filter((r) => str(r.key) && str(r.key) !== "reporter_name");
    if (sv.length) await q(db.from("settings").upsert(sv.map((r) => ({ key: str(r.key), value: str(r.value) }))));
  } else fail("ไม่รู้จักส่วนข้อมูล " + part);
  await log(u, "นำเข้าข้อมูลจาก Excel", `${part} ${rows.length} แถว`);
  return out;
}
async function holidaysSave(u: Any, p: Any) {
  const list = (p.list || []).filter((h: Any) => isDate(str(h.date)));
  await q(db.from("holidays").delete().gte("date", "1900-01-01"));
  if (list.length) await q(db.from("holidays").upsert(list.map((h: Any) => ({ date: str(h.date), name: str(h.name) }))));
  await log(u, "แก้ไขวันหยุด", list.length + " วัน"); return list.length;
}
async function settingsSave(u: Any, p: Any) {
  const allowed = ["school_name", "area_name", "system_name", "academic_year", "semester", "term_start", "term_end", "default_password", "absent_threshold", "allow_backdate_days", "director_name", "school_reporter_name", "school_reporter_position", ...LEVELS.map((l) => "level_head_" + l)];
  const rows = Object.keys(p.values || {}).filter((k) => allowed.includes(k)).map((k) => ({ key: k, value: str(p.values[k]) }));
  if (rows.length) await q(db.from("settings").upsert(rows));
  await log(u, "แก้ไขการตั้งค่า", rows.map((r) => r.key).join(",")); return true;
}
async function attList(_u: Any, p: Any) {
  let b = db.from("attendance").select("date,class_id,present,late,sick,personal,absent,total,recorded_by,updated_at");
  if (p.date) b = b.eq("date", p.date);
  if (p.classId) b = b.eq("class_id", p.classId);
  if (p.month) b = b.gte("date", p.month + "-01").lte("date", monthEnd(p.month));
  const r = await q<Any[]>(b.order("date", { ascending: false }).order("class_id").limit(500));
  return r.map((a) => ({ key: a.date + "|" + a.class_id, date: a.date, classId: a.class_id, present: a.present, late: a.late, sick: a.sick, personal: a.personal, absent: a.absent, total: a.total, recordedBy: a.recorded_by, updatedAt: fmtTs(a.updated_at) }));
}
async function attDelete(u: Any, p: Any) {
  const [d, c] = str(p.key).split("|");
  await q(db.from("attendance").delete().eq("date", d).eq("class_id", c));
  await log(u, "ลบการเช็คชื่อ", p.key); return true;
}

type Fn = (u: Any, p: Any) => Promise<Any>;
const ADMIN = ["admin"];
const ACTIONS: Record<string, { f: Fn; roles?: string[] }> = {
  bootstrap: { f: bootstrap }, changePassword: { f: changePassword }, roster: { f: roster },
  save: { f: save, roles: ["admin", "teacher"] }, dashboard: { f: dashboard }, report: { f: report }, studentHistory: { f: studentHistory },
  usersList: { f: async () => (await users()).map((u) => ({ ...pubUser(u), active: u.active, lastLogin: u.lastLogin })), roles: ADMIN },
  userSave: { f: userSave, roles: ADMIN },
  userResetPw: { f: async (u, p) => { const r = await q<Any[]>(db.from("app_users").update({ password_hash: "", salt: "" }).eq("user_id", p.userId).select("name")); if (!r[0]) fail("ไม่พบผู้ใช้"); await db.from("sessions").delete().eq("user_id", p.userId); await log(u, "รีเซ็ตรหัสผ่าน", r[0].name); return (await settings()).default_password || "1234"; }, roles: ADMIN },
  userDelete: { f: async (u, p) => { if (p.userId === u.userId) fail("ไม่สามารถลบบัญชีของตนเองได้"); const r = await q<Any[]>(db.from("app_users").delete().eq("user_id", p.userId).select("name")); await log(u, "ลบผู้ใช้", r[0]?.name || p.userId); return true; }, roles: ADMIN },
  classSave: { f: classSave, roles: ADMIN }, classDelete: { f: classDelete, roles: ADMIN },
  studentsList: { f: async (_u, p) => p.classId ? await classStudents(p.classId, true) : [], roles: ADMIN },
  studentSave: { f: studentSave, roles: ADMIN },
  studentDelete: { f: async (u, p) => { const r = await q<Any[]>(db.from("students").delete().eq("student_id", str(p.studentId)).select("student_id,first_name,class_id")); if (!r[0]) fail("ไม่พบนักเรียน"); await log(u, "ลบนักเรียน", `${r[0].student_id} ${r[0].first_name} ${r[0].class_id}`); return true; }, roles: ADMIN },
  studentsRenumber: { f: studentsRenumber, roles: ADMIN }, studentsImport: { f: studentsImport, roles: ADMIN }, importAll: { f: importAll, roles: ADMIN },
  holidaysSave: { f: holidaysSave, roles: ADMIN }, settingsSave: { f: settingsSave, roles: ADMIN },
  attList: { f: attList, roles: ADMIN }, attDelete: { f: attDelete, roles: ADMIN },
  logs: { f: async () => (await q<Any[]>(db.from("logs").select("*").order("id", { ascending: false }).limit(300))).map((x) => ({ time: fmtTs(x.time), user: x.user_name, action: x.action, detail: x.detail })), roles: ADMIN },
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const json = (o: Any) => new Response(JSON.stringify(o), { headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" } });
  try {
    const { action, token, payload } = await req.json();
    const p = payload || {};
    let data: Any;
    if (action === "publicInfo") data = await publicInfo();
    else if (action === "login") data = await login(p);
    else if (action === "logout") { if (token) await db.from("sessions").delete().eq("token", token); data = true; }
    else {
      const u = await auth(token), a = ACTIONS[action];
      if (!a) fail("ไม่รู้จักคำสั่ง " + action);
      if (a.roles && !a.roles.includes(u.role)) fail("คุณไม่มีสิทธิ์ใช้งานส่วนนี้");
      data = await a.f(u, p);
    }
    return json({ ok: true, data });
  } catch (e) {
    if (!(e instanceof AppError)) console.error(e);
    return json({ ok: false, error: e instanceof AppError ? e.message : "เกิดข้อผิดพลาดในระบบ: " + String((e as Error)?.message || e) });
  }
});
