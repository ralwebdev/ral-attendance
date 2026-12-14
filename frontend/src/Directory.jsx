import React, { useCallback, useEffect, useState } from 'react';
import { parseDirectoryCsv, templateCsv } from './directoryCsv.js';

const sections = ['faculty', 'students', 'courses', 'batches'];
const labels = { faculty: 'Faculty', students: 'Students', courses: 'Courses', batches: 'Batches' };
const fields = {
  faculty: [['userId', 'User ID'], ['name', 'Name'], ['emailNormalized', 'Email'], ['password', 'Initial password']],
  students: [['userId', 'User ID'], ['name', 'Name'], ['emailNormalized', 'Email'], ['password', 'Initial password'], ['parentName', 'Parent name'], ['parentEmail', 'Parent email']],
  courses: [['code', 'Course code'], ['name', 'Course name']],
  batches: [['batchCode', 'Batch code'], ['courseId', 'Course'], ['teacherId', 'Faculty'], ['mode', 'Mode'], ['locationOrLink', 'Location or meeting link']]
};

export default function Directory({ api }) {
  const [section, setSection] = useState('faculty');
  const [records, setRecords] = useState({ faculty: [], students: [], courses: [], batches: [] });
  const [cursors, setCursors] = useState({});
  const [form, setForm] = useState({});
  const [editId, setEditId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [csvFile, setCsvFile] = useState(null);
  const [csvResult, setCsvResult] = useState(null);
  const [batch, setBatch] = useState('');
  const [student, setStudent] = useState('');
  const [enrollments, setEnrollments] = useState([]);
  const [enrollmentCursor, setEnrollmentCursor] = useState(null);
  const load = useCallback(async (key, cursor) => {
    const result = await api(`${key}${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`);
    setRecords(previous => ({ ...previous, [key]: cursor ? [...previous[key], ...result.data] : result.data }));
    setCursors(previous => ({ ...previous, [key]: result.meta.nextCursor }));
  }, [api]);
  useEffect(() => { Promise.all(sections.map(key => load(key))).catch(error => setMessage(error.message)); }, [load]);
  function changeSection(key) { setSection(key); setForm({}); setEditId(null); setMessage(''); setCsvFile(null); setCsvResult(null); }
  function downloadTemplate() {
    const url = URL.createObjectURL(new Blob([templateCsv(section)], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = `${section}-template.csv`; document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function allRecords(key) {
    let cursor; const rows = [];
    do { const response = await api(`${key}?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`); rows.push(...response.data); cursor = response.meta.nextCursor; } while (cursor);
    return rows;
  }
  async function uploadCsv(event) {
    event.preventDefault(); setCsvResult(null);
    if (!csvFile) { setCsvResult({ error: 'Choose a CSV file.' }); return; }
    if (csvFile.size > 1024 * 1024) { setCsvResult({ error: 'The CSV file must be 1 MB or smaller.' }); return; }
    setBusy(true); let created = 0; const failures = []; let stopped = false;
    try {
      const rows = parseDirectoryCsv(await csvFile.text(), section);
      let courses, faculty;
      if (section === 'batches') {
        [courses, faculty] = await Promise.all([allRecords('courses'), allRecords('faculty')]);
        courses = new Map(courses.filter(row => row.active).map(row => [row.code, row._id]));
        faculty = new Map(faculty.filter(row => row.isActive).map(row => [row.userId, row.id]));
      }
      for (const row of rows) {
        const payload = { ...row.values };
        if (section === 'batches') {
          payload.courseId = courses.get(payload.courseCode); payload.teacherId = faculty.get(payload.facultyUserId);
          delete payload.courseCode; delete payload.facultyUserId;
          if (!payload.courseId || !payload.teacherId) { failures.push(`Line ${row.line}: Active course code or faculty user ID not found.`); continue; }
        }
        try { await api(section, 'POST', payload); created++; }
        catch (error) {
          if (!error.status || error.status >= 500) { failures.push(`Line ${row.line}: ${error.message}. The result may be uncertain; check the directory before retrying.`); stopped = true; break; }
          failures.push(`Line ${row.line}: ${error.message}.`);
          if (error.status === 401 || error.status === 403 || error.status === 429) { stopped = true; break; }
        }
      }
      setCsvFile(null); event.target.reset();
      try { await load(section); } catch { failures.push('The directory could not be refreshed. Reload the page to see imported records.'); }
      setCsvResult({ created, failures, stopped });
    } catch (error) { setCsvResult({ error: error.message }); } finally { setBusy(false); }
  }
  async function save(event) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      const payload = { ...form };
      if (editId) { delete payload.password; delete payload.userId; delete payload.code; delete payload.batchCode; delete payload.teacherId; }
      await api(`${section}${editId ? `/${editId}` : ''}`, editId ? 'PATCH' : 'POST', payload);
      setForm({}); setEditId(null); await load(section); setMessage('Saved.');
    } catch (error) { setMessage(error.message); } finally { setBusy(false); }
  }
  function edit(row) {
    const allowed = fields[section].filter(([key]) => !['userId', 'password', 'code', 'batchCode', 'teacherId'].includes(key));
    setForm(Object.fromEntries(allowed.map(([key]) => [key, row[key] ?? '']))); setEditId(row.id || row._id); setMessage('');
  }
  async function toggle(row) {
    setBusy(true); setMessage('');
    try { const key = ['faculty', 'students'].includes(section) ? 'isActive' : 'active'; await api(`${section}/${row.id || row._id}`, 'PATCH', { [key]: !row[key] }); await load(section); setMessage('Status updated.'); }
    catch (error) { setMessage(error.message); } finally { setBusy(false); }
  }
  async function enroll(event) {
    event.preventDefault(); setBusy(true); setMessage('');
    try { await api(`batches/${batch}/enrollments`, 'POST', { studentIds: [student] }); const response = await api(`batches/${batch}/enrollments`); setEnrollments(response.data); setEnrollmentCursor(response.meta.nextCursor); setMessage('Enrollment saved.'); }
    catch (error) { setMessage(error.message); } finally { setBusy(false); }
  }
  async function showEnrollments(value) { setBatch(value); setEnrollments([]); setEnrollmentCursor(null); if (value) { try { const response = await api(`batches/${value}/enrollments`); setEnrollments(response.data); setEnrollmentCursor(response.meta.nextCursor); } catch (error) { setMessage(error.message); } } }
  async function moreEnrollments() { try { const response = await api(`batches/${batch}/enrollments?cursor=${encodeURIComponent(enrollmentCursor)}`); setEnrollments(previous => [...previous, ...response.data]); setEnrollmentCursor(response.meta.nextCursor); } catch (error) { setMessage(error.message); } }
  async function removeEnrollment(studentId) { setBusy(true); try { await api(`batches/${batch}/enrollments/${studentId}`, 'PATCH', { active: false }); const response = await api(`batches/${batch}/enrollments`); setEnrollments(response.data); setEnrollmentCursor(response.meta.nextCursor); setMessage('Enrollment deactivated.'); } catch (error) { setMessage(error.message); } finally { setBusy(false); } }
  async function assignFaculty(event) { event.preventDefault(); setBusy(true); try { await api(`batches/${batch}/assign-faculty`, 'POST', { teacherId: event.currentTarget.elements.teacherId.value }); await load('batches'); setMessage('Faculty assigned.'); } catch (error) { setMessage(error.message); } finally { setBusy(false); } }
  return <section aria-labelledby="directory-title"><h3 id="directory-title">Directory &amp; setup</h3><nav className="tabs" aria-label="Directory sections">{sections.map(key => <button className={section === key ? 'selected' : 'tab'} type="button" key={key} disabled={busy} onClick={() => changeSection(key)}>{labels[key]}</button>)}</nav>
    <h4>Import {labels[section]} from CSV</h4><p>Download the sample, replace the example row with your data, and upload the completed CSV file. Up to 500 rows per file.</p>{section === 'batches' && <p>Use the existing active course code and faculty user ID. Mode must be ONLINE or OFFLINE.</p>}{['faculty', 'students'].includes(section) && <p>Each initial password must contain at least 12 characters. Keep completed files containing passwords secure.</p>}
    <button type="button" className="tab" onClick={downloadTemplate}>Download {labels[section]} sample CSV</button><form key={section} onSubmit={uploadCsv}><label>Choose {labels[section]} CSV<input type="file" accept=".csv,text/csv" required onChange={e => { setCsvFile(e.target.files[0] || null); setCsvResult(null); }} /></label><button disabled={busy}>Upload {labels[section]} CSV</button></form>
    {csvResult && <div className="notice" role="status">{csvResult.error || <><p>{csvResult.created} record(s) created.{csvResult.stopped ? ' Import stopped; remaining rows were not processed.' : ''}</p>{csvResult.failures.length > 0 && <ul>{csvResult.failures.map((failure, index) => <li key={index}>{failure}</li>)}</ul>}</>}</div>}
    <h4>{editId ? 'Edit' : 'Add'} {labels[section]}</h4><form onSubmit={save}>{fields[section].filter(([key]) => !editId || !['userId', 'password', 'code', 'batchCode', 'teacherId'].includes(key)).map(([key, label]) => <label key={key}>{label}{['courseId', 'teacherId', 'mode'].includes(key) ? <select required value={form[key] || ''} onChange={e => setForm({ ...form, [key]: e.target.value })}><option value="">Select</option>{(key === 'mode' ? [{ value: 'ONLINE', name: 'Online' }, { value: 'OFFLINE', name: 'Offline' }] : records[key === 'courseId' ? 'courses' : 'faculty'].filter(row => row.active !== false && row.isActive !== false).map(row => ({ value: row._id || row.id, name: row.name }))).map(option => <option key={option.value} value={option.value}>{option.name}</option>)}</select> : <input required type={key === 'password' ? 'password' : key.toLowerCase().includes('email') ? 'email' : 'text'} minLength={key === 'password' ? 12 : undefined} value={form[key] || ''} onChange={e => setForm({ ...form, [key]: e.target.value })} />}</label>)}<button disabled={busy} type="submit">{editId ? 'Save changes' : 'Create'}</button>{editId && <button className="tab" type="button" onClick={() => { setEditId(null); setForm({}); }}>Cancel edit</button>}</form>
    <h4>{labels[section]} directory</h4>{records[section].length === 0 ? <p>No records loaded.</p> : <ul className="records">{records[section].map(row => <li key={row.id || row._id}><strong>{row.name || row.batchCode}</strong> <span>{row.userId || row.code || ''} · {(row.isActive ?? row.active) ? 'Active' : 'Inactive'}</span>{section === 'students' && <span>Parent: {row.parentName} ({row.parentEmail})</span>}<div className="actions"><button type="button" className="tab" onClick={() => edit(row)}>Edit</button><button type="button" className="tab" disabled={busy} onClick={() => toggle(row)}>{(row.isActive ?? row.active) ? 'Deactivate' : 'Activate'}</button></div></li>)}</ul>}{cursors[section] && <button className="tab" type="button" onClick={() => load(section, cursors[section]).catch(error => setMessage(error.message))}>Load more</button>}
    {section === 'batches' && <><h4>Assignments &amp; enrollments</h4><label>Batch<select value={batch} onChange={e => showEnrollments(e.target.value)}><option value="">Select</option>{records.batches.map(row => <option value={row._id} key={row._id}>{row.batchCode}</option>)}</select></label>{batch && <><form onSubmit={assignFaculty}><label>Assign faculty<select name="teacherId" required defaultValue=""><option value="">Select</option>{records.faculty.filter(row => row.isActive).map(row => <option value={row.id} key={row.id}>{row.name}</option>)}</select></label><button disabled={busy}>Assign faculty</button></form><form onSubmit={enroll}><label>Enroll student<select required value={student} onChange={e => setStudent(e.target.value)}><option value="">Select</option>{records.students.filter(row => row.isActive).map(row => <option value={row.id} key={row.id}>{row.name}</option>)}</select></label><button disabled={busy}>Enroll student</button></form><ul className="records">{enrollments.filter(row => row.active).map(row => <li key={row._id}><span>{records.students.find(item => item.id === row.studentId)?.name || row.studentId}</span><button type="button" className="tab" disabled={busy} onClick={() => removeEnrollment(row.studentId)}>Deactivate enrollment</button></li>)}</ul>{enrollmentCursor && <button type="button" className="tab" onClick={moreEnrollments}>Load more enrollments</button>}</>}</>}
    {message && <p className="notice" role="status">{message}</p>}</section>;
}
