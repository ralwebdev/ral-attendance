import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FileDownIcon, FolderIcon, UploadIcon } from '../student/Icons.jsx';
import { parseDirectoryCsv, templateCsv } from '../directoryCsv.js';

const SECTIONS = ['faculty', 'students', 'courses', 'batches'];
const LABELS = {
  faculty: 'Faculty',
  students: 'Students',
  courses: 'Courses',
  batches: 'Batches'
};
const FIELDS = {
  faculty: [
    ['userId', 'User ID'],
    ['name', 'Name'],
    ['emailNormalized', 'Email'],
    ['password', 'Initial password']
  ],
  students: [
    ['userId', 'User ID'],
    ['name', 'Name'],
    ['emailNormalized', 'Email'],
    ['password', 'Initial password'],
    ['parentName', 'Parent name'],
    ['parentEmail', 'Parent email']
  ],
  courses: [
    ['code', 'Course code'],
    ['name', 'Course name']
  ],
  batches: [
    ['batchCode', 'Batch code'],
    ['courseId', 'Course'],
    ['teacherId', 'Faculty'],
    ['mode', 'Mode'],
    ['locationOrLink', 'Location or meeting link']
  ]
};

export default function AdminDirectoryTab({ api }) {
  const [section, setSection] = useState('faculty');
  const [records, setRecords] = useState({
    faculty: [],
    students: [],
    courses: [],
    batches: []
  });
  const [cursors, setCursors] = useState({});
  const [form, setForm] = useState({});
  const [editId, setEditId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [csvFile, setCsvFile] = useState(null);
  const [csvResult, setCsvResult] = useState(null);
  const [batch, setBatch] = useState('');
  const [student, setStudent] = useState('');
  const [enrollments, setEnrollments] = useState([]);
  const [enrollmentCursor, setEnrollmentCursor] = useState(null);

  const load = useCallback(
    async (key, cursor) => {
      const result = await api(
        `${key}${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`
      );
      setRecords(previous => ({
        ...previous,
        [key]: cursor ? [...previous[key], ...result.data] : result.data
      }));
      setCursors(previous => ({ ...previous, [key]: result.meta.nextCursor }));
    },
    [api]
  );

  useEffect(() => {
    Promise.all(SECTIONS.map(key => load(key))).catch(err => setError(err.message));
  }, [load]);

  function changeSection(key) {
    setSection(key);
    setForm({});
    setEditId(null);
    setMessage('');
    setError('');
    setSearch('');
    setCsvFile(null);
    setCsvResult(null);
  }

  function downloadTemplate() {
    const url = URL.createObjectURL(
      new Blob([templateCsv(section)], { type: 'text/csv;charset=utf-8' })
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = `${section}-template.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function allRecords(key) {
    let cursor;
    const rows = [];
    do {
      const response = await api(
        `${key}?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`
      );
      rows.push(...response.data);
      cursor = response.meta.nextCursor;
    } while (cursor);
    return rows;
  }

  async function uploadCsv(event) {
    event.preventDefault();
    setCsvResult(null);
    setError('');
    if (!csvFile) {
      setCsvResult({ error: 'Choose a CSV file.' });
      return;
    }
    if (csvFile.size > 1024 * 1024) {
      setCsvResult({ error: 'The CSV file must be 1 MB or smaller.' });
      return;
    }
    setBusy(true);
    let created = 0;
    const failures = [];
    let stopped = false;
    try {
      const rows = parseDirectoryCsv(await csvFile.text(), section);
      let courses;
      let faculty;
      if (section === 'batches') {
        [courses, faculty] = await Promise.all([
          allRecords('courses'),
          allRecords('faculty')
        ]);
        courses = new Map(
          courses.filter(row => row.active).map(row => [row.code, row._id])
        );
        faculty = new Map(
          faculty.filter(row => row.isActive).map(row => [row.userId, row.id])
        );
      }
      for (const row of rows) {
        const payload = { ...row.values };
        if (section === 'batches') {
          payload.courseId = courses.get(payload.courseCode);
          payload.teacherId = faculty.get(payload.facultyUserId);
          delete payload.courseCode;
          delete payload.facultyUserId;
          if (!payload.courseId || !payload.teacherId) {
            failures.push(
              `Line ${row.line}: Active course code or faculty user ID not found.`
            );
            continue;
          }
        }
        try {
          await api(section, 'POST', payload);
          created++;
        } catch (err) {
          if (!err.status || err.status >= 500) {
            failures.push(
              `Line ${row.line}: ${err.message}. The result may be uncertain; check the directory before retrying.`
            );
            stopped = true;
            break;
          }
          failures.push(`Line ${row.line}: ${err.message}.`);
          if (err.status === 401 || err.status === 403 || err.status === 429) {
            stopped = true;
            break;
          }
        }
      }
      setCsvFile(null);
      event.target.reset();
      try {
        await load(section);
      } catch {
        failures.push(
          'The directory could not be refreshed. Reload the page to see imported records.'
        );
      }
      setCsvResult({ created, failures, stopped });
    } catch (err) {
      setCsvResult({ error: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    setError('');
    try {
      const payload = { ...form };
      if (editId) {
        delete payload.password;
        delete payload.userId;
        delete payload.code;
        delete payload.batchCode;
        delete payload.teacherId;
      }
      await api(`${section}${editId ? `/${editId}` : ''}`, editId ? 'PATCH' : 'POST', payload);
      setForm({});
      setEditId(null);
      await load(section);
      setMessage('Saved.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function edit(row) {
    const allowed = FIELDS[section].filter(
      ([key]) => !['userId', 'password', 'code', 'batchCode', 'teacherId'].includes(key)
    );
    setForm(Object.fromEntries(allowed.map(([key]) => [key, row[key] ?? ''])));
    setEditId(row.id || row._id);
    setMessage('');
    setError('');
  }

  async function toggle(row) {
    setBusy(true);
    setMessage('');
    setError('');
    try {
      const key = ['faculty', 'students'].includes(section) ? 'isActive' : 'active';
      await api(`${section}/${row.id || row._id}`, 'PATCH', { [key]: !row[key] });
      await load(section);
      setMessage('Status updated.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function showEnrollments(value) {
    setBatch(value);
    setEnrollments([]);
    setEnrollmentCursor(null);
    if (value) {
      try {
        const response = await api(`batches/${value}/enrollments`);
        setEnrollments(response.data);
        setEnrollmentCursor(response.meta.nextCursor);
      } catch (err) {
        setError(err.message);
      }
    }
  }

  async function moreEnrollments() {
    try {
      const response = await api(
        `batches/${batch}/enrollments?cursor=${encodeURIComponent(enrollmentCursor)}`
      );
      setEnrollments(previous => [...previous, ...response.data]);
      setEnrollmentCursor(response.meta.nextCursor);
    } catch (err) {
      setError(err.message);
    }
  }

  async function enroll(event) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    setError('');
    try {
      await api(`batches/${batch}/enrollments`, 'POST', { studentIds: [student] });
      const response = await api(`batches/${batch}/enrollments`);
      setEnrollments(response.data);
      setEnrollmentCursor(response.meta.nextCursor);
      setStudent('');
      setMessage('Enrollment saved.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function removeEnrollment(studentId) {
    setBusy(true);
    setError('');
    try {
      await api(`batches/${batch}/enrollments/${studentId}`, 'PATCH', { active: false });
      const response = await api(`batches/${batch}/enrollments`);
      setEnrollments(response.data);
      setEnrollmentCursor(response.meta.nextCursor);
      setMessage('Enrollment deactivated.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function assignFaculty(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(`batches/${batch}/assign-faculty`, 'POST', {
        teacherId: event.currentTarget.elements.teacherId.value
      });
      await load('batches');
      setMessage('Faculty assigned.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = records[section] || [];
    if (!q) return list;
    return list.filter(row => {
      const hay = [
        row.name,
        row.batchCode,
        row.userId,
        row.code,
        row.emailNormalized,
        row.parentName,
        row.parentEmail,
        row.locationOrLink
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [records, section, search]);

  return (
    <>
      <div className="sp-section-head">
        <div>
          <h3>Directory &amp; setup</h3>
          <p className="sp-section-sub">
            Manage faculty, students, courses, batches, CSV imports, and batch enrollments
          </p>
        </div>
      </div>

      <div className="ap-segment-bar" role="tablist" aria-label="Directory sections">
        {SECTIONS.map(key => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={section === key}
            disabled={busy}
            className={`sp-chip${section === key ? ' is-active' : ''}`}
            onClick={() => changeSection(key)}
          >
            {LABELS[key]} ({records[key].length})
          </button>
        ))}
      </div>

      {error && (
        <div className="sp-banner is-error" role="alert">
          <span>{error}</span>
          <button type="button" className="sp-banner-close" onClick={() => setError('')}>
            Dismiss
          </button>
        </div>
      )}

      {message && (
        <div className="sp-banner is-success" role="status">
          <span>{message}</span>
          <button type="button" className="sp-banner-close" onClick={() => setMessage('')}>
            Dismiss
          </button>
        </div>
      )}

      <div className="ap-two-col">
        {/* Left Column: Create/Edit + CSV Bulk Import */}
        <div className="ap-col-stack">
          <section className="sp-card">
            <div className="sp-card-top">
              <h4 style={{ margin: 0, fontSize: '1.02rem' }}>
                {editId ? 'Edit' : 'Add'} {LABELS[section]}
              </h4>
              {editId && (
                <button
                  type="button"
                  className="sp-btn-sm"
                  onClick={() => {
                    setEditId(null);
                    setForm({});
                  }}
                >
                  Cancel edit
                </button>
              )}
            </div>

            <form onSubmit={save} style={{ marginTop: 0 }}>
              {FIELDS[section]
                .filter(
                  ([key]) =>
                    !editId ||
                    !['userId', 'password', 'code', 'batchCode', 'teacherId'].includes(key)
                )
                .map(([key, label]) => (
                  <label key={key}>
                    {label}
                    {['courseId', 'teacherId', 'mode'].includes(key) ? (
                      <select
                        required
                        value={form[key] || ''}
                        onChange={e => setForm({ ...form, [key]: e.target.value })}
                      >
                        <option value="">Select</option>
                        {(key === 'mode'
                          ? [
                              { value: 'ONLINE', name: 'Online' },
                              { value: 'OFFLINE', name: 'Offline' }
                            ]
                          : records[key === 'courseId' ? 'courses' : 'faculty']
                              .filter(row => row.active !== false && row.isActive !== false)
                              .map(row => ({
                                value: row._id || row.id,
                                name: row.name
                              }))
                        ).map(option => (
                          <option key={option.value} value={option.value}>
                            {option.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        required
                        type={
                          key === 'password'
                            ? 'password'
                            : key.toLowerCase().includes('email')
                              ? 'email'
                              : 'text'
                        }
                        minLength={key === 'password' ? 12 : undefined}
                        value={form[key] || ''}
                        onChange={e => setForm({ ...form, [key]: e.target.value })}
                      />
                    )}
                  </label>
                ))}
              <button disabled={busy} type="submit" className="sp-btn-primary">
                {editId ? 'Save changes' : `Create ${LABELS[section].toLowerCase()}`}
              </button>
            </form>
          </section>

          <section className="sp-card">
            <div className="sp-card-top">
              <div>
                <h4 style={{ margin: 0, fontSize: '1.02rem' }}>
                  Import {LABELS[section]} from CSV
                </h4>
                <p className="sp-section-sub">Up to 500 rows per file (max 1 MB)</p>
              </div>
              <button type="button" className="sp-btn-sm" onClick={downloadTemplate}>
                <FileDownIcon width={14} height={14} />
                Sample CSV
              </button>
            </div>

            {section === 'batches' && (
              <p className="sp-section-sub" style={{ margin: 0 }}>
                Use an existing active course code and faculty user ID. Mode must be ONLINE or OFFLINE.
              </p>
            )}
            {['faculty', 'students'].includes(section) && (
              <p className="sp-section-sub" style={{ margin: 0 }}>
                Initial passwords must be at least 12 characters. Keep CSV files containing passwords secure.
              </p>
            )}

            <form key={section} onSubmit={uploadCsv} style={{ marginTop: 0 }}>
              <label>
                Choose {LABELS[section]} CSV file
                <input
                  type="file"
                  accept=".csv,text/csv"
                  required
                  onChange={e => {
                    setCsvFile(e.target.files[0] || null);
                    setCsvResult(null);
                  }}
                />
              </label>
              <button disabled={busy} type="submit" className="sp-btn-secondary">
                <UploadIcon width={15} height={15} />
                Upload {LABELS[section]} CSV
              </button>
            </form>

            {csvResult && (
              <div
                className={`sp-banner ${csvResult.error || csvResult.failures?.length ? 'is-error' : 'is-success'}`}
                role="status"
              >
                <div>
                  {csvResult.error ? (
                    <span>{csvResult.error}</span>
                  ) : (
                    <>
                      <strong>
                        {csvResult.created} record(s) created.
                        {csvResult.stopped ? ' Import stopped; remaining rows were not processed.' : ''}
                      </strong>
                      {csvResult.failures.length > 0 && (
                        <ul style={{ margin: '0.4rem 0 0', paddingLeft: '1.2rem' }}>
                          {csvResult.failures.map((failure, index) => (
                            <li key={index}>{failure}</li>
                          ))}
                        </ul>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Directory Table + Batch Assignments/Enrollments */}
        <div className="ap-col-stack">
          <section className="sp-card">
            <div className="sp-card-top">
              <h4 style={{ margin: 0, fontSize: '1.02rem' }}>{LABELS[section]} directory</h4>
              <input
                type="search"
                placeholder={`Filter loaded ${LABELS[section].toLowerCase()}…`}
                value={search}
                onChange={e => setSearch(e.target.value)}
                style={{ maxWidth: '16rem' }}
              />
            </div>

            {filteredRows.length === 0 ? (
              <div className="sp-empty">
                <div className="sp-empty-icon">
                  <FolderIcon width={24} height={24} />
                </div>
                <h4>No records found</h4>
                <p>Create a record on the left or import from CSV.</p>
              </div>
            ) : (
              <div className="table-wrap" style={{ margin: 0 }}>
                <table className="ap-table">
                  <thead>
                    <tr>
                      <th scope="col">Name / Code</th>
                      <th scope="col">Details</th>
                      <th scope="col">Status</th>
                      <th scope="col">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRows.map(row => {
                      const active = row.isActive ?? row.active;
                      const rowId = row.id || row._id;
                      return (
                        <tr key={rowId}>
                          <td>
                            <strong>{row.name || row.batchCode}</strong>
                            <br />
                            <small>{row.userId || row.code || ''}</small>
                          </td>
                          <td>
                            {section === 'students' ? (
                              <span>
                                Parent: {row.parentName || '—'}
                                <br />
                                <small>{row.parentEmail || ''}</small>
                              </span>
                            ) : section === 'batches' ? (
                              <span>
                                {row.mode} · {row.locationOrLink}
                              </span>
                            ) : (
                              <span>{row.emailNormalized || '—'}</span>
                            )}
                          </td>
                          <td>
                            <span className={`sp-pill ${active ? 'is-emerald' : 'is-slate'}`}>
                              {active ? 'Active' : 'Inactive'}
                            </span>
                          </td>
                          <td>
                            <div className="sp-pill-group">
                              <button
                                type="button"
                                className="sp-btn-sm"
                                onClick={() => edit(row)}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                className="sp-btn-sm"
                                disabled={busy}
                                onClick={() => toggle(row)}
                              >
                                {active ? 'Deactivate' : 'Activate'}
                              </button>
                              {section === 'batches' && (
                                <button
                                  type="button"
                                  className="sp-btn-sm is-join"
                                  onClick={() => showEnrollments(row._id)}
                                >
                                  Manage
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {cursors[section] && (
              <button
                type="button"
                className="sp-load-more"
                onClick={() =>
                  load(section, cursors[section]).catch(err => setError(err.message))
                }
              >
                Load more {LABELS[section].toLowerCase()}
              </button>
            )}
          </section>

          {section === 'batches' && (
            <section className="sp-card">
              <div className="sp-card-top">
                <div>
                  <h4 style={{ margin: 0, fontSize: '1.02rem' }}>
                    Batch assignments &amp; enrollments
                  </h4>
                  <p className="sp-section-sub">
                    Assign faculty or enroll/remove students for a batch
                  </p>
                </div>
              </div>

              <label>
                Selected batch
                <select value={batch} onChange={e => showEnrollments(e.target.value)}>
                  <option value="">Select a batch</option>
                  {records.batches.map(row => (
                    <option value={row._id} key={row._id}>
                      {row.batchCode}
                    </option>
                  ))}
                </select>
              </label>

              {batch && (
                <>
                  <div className="ap-two-col">
                    <form onSubmit={assignFaculty} style={{ marginTop: 0 }}>
                      <label>
                        Assign faculty
                        <select name="teacherId" required defaultValue="">
                          <option value="">Select faculty</option>
                          {records.faculty
                            .filter(row => row.isActive)
                            .map(row => (
                              <option value={row.id} key={row.id}>
                                {row.name}
                              </option>
                            ))}
                        </select>
                      </label>
                      <button type="submit" className="sp-btn-secondary" disabled={busy}>
                        Assign faculty
                      </button>
                    </form>

                    <form onSubmit={enroll} style={{ marginTop: 0 }}>
                      <label>
                        Enroll student
                        <select
                          required
                          value={student}
                          onChange={e => setStudent(e.target.value)}
                        >
                          <option value="">Select student</option>
                          {records.students
                            .filter(row => row.isActive)
                            .map(row => (
                              <option value={row.id} key={row.id}>
                                {row.name}
                              </option>
                            ))}
                        </select>
                      </label>
                      <button type="submit" className="sp-btn-primary" disabled={busy}>
                        Enroll student
                      </button>
                    </form>
                  </div>

                  <div className="table-wrap" style={{ margin: 0 }}>
                    <table className="ap-table">
                      <thead>
                        <tr>
                          <th scope="col">Enrolled student</th>
                          <th scope="col">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {enrollments.filter(row => row.active).length === 0 ? (
                          <tr>
                            <td colSpan={2}>
                              <small>No active enrollments in this batch.</small>
                            </td>
                          </tr>
                        ) : (
                          enrollments
                            .filter(row => row.active)
                            .map(row => (
                              <tr key={row._id}>
                                <td>
                                  {records.students.find(item => item.id === row.studentId)
                                    ?.name || row.studentId}
                                </td>
                                <td>
                                  <button
                                    type="button"
                                    className="sp-btn-sm is-danger"
                                    disabled={busy}
                                    onClick={() => removeEnrollment(row.studentId)}
                                  >
                                    Deactivate enrollment
                                  </button>
                                </td>
                              </tr>
                            ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  {enrollmentCursor && (
                    <button type="button" className="sp-load-more" onClick={moreEnrollments}>
                      Load more enrollments
                    </button>
                  )}
                </>
              )}
            </section>
          )}
        </div>
      </div>
    </>
  );
}
