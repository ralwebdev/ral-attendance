import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import Directory from './Directory.jsx';
import Scheduling from './Scheduling.jsx';
import Today from './Today.jsx';
import Issues from './Issues.jsx';
import Dashboard from './Dashboard.jsx';
import Reports from './Reports.jsx';
import Audit from './Audit.jsx';
import StudentPortal from './StudentPortal.jsx';
import FacultyPortal from './FacultyPortal.jsx';
import AdminPortal from './AdminPortal.jsx';
import { EyeIcon, EyeOffIcon } from './student/Icons.jsx';

let csrf = '';
async function request(path, body) {
  const response = await fetch(`/api/v1/auth/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'same-origin',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  const json = await response.json();
  if (!response.ok) {
    const error = new Error(json.error?.message || 'Request failed');
    error.status = response.status;
    throw error;
  }
  return json.data;
}
let refreshInFlight;
async function directoryRequest(path, method = 'GET', body, idempotencyKey) {
  const options = {
    method,
    credentials: 'same-origin',
    headers:
      method === 'GET'
        ? {}
        : {
            'Content-Type': 'application/json',
            'X-CSRF-Token': csrf,
            ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {})
          },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  };
  let response = await fetch(`/api/v1/${path}`, options);
  if (response.status === 401) {
    refreshInFlight ||= request('refresh', {}).finally(() => {
      refreshInFlight = null;
    });
    try {
      await refreshInFlight;
      response = await fetch(`/api/v1/${path}`, options);
    } catch {
      throw new Error('Session expired. Sign in again.');
    }
  }
  const json = await response.json();
  if (!response.ok) {
    const error = new Error(json.error?.message || 'Request failed');
    error.status = response.status;
    throw error;
  }
  return json;
}
async function downloadReport(path, filename) {
  let response = await fetch(`/api/v1/${path}`, { credentials: 'same-origin' });
  if (response.status === 401) {
    refreshInFlight ||= request('refresh', {}).finally(() => {
      refreshInFlight = null;
    });
    await refreshInFlight;
    response = await fetch(`/api/v1/${path}`, { credentials: 'same-origin' });
  }
  if (!response.ok) {
    const body = await response.json();
    throw new Error(body.error?.message || 'Download failed');
  }
  const link = document.createElement('a');
  const url = URL.createObjectURL(await response.blob());
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const initialReset = new URLSearchParams(window.location.search).get('reset');
if (initialReset) window.history.replaceState(null, '', window.location.pathname);

function App() {
  const [user, setUser] = useState(null);
  const [mode, setMode] = useState(initialReset ? 'reset' : 'login');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    (async () => {
      try {
        csrf = (await request('csrf')).csrfToken;
        if (!initialReset) {
          try {
            setUser((await request('me')).user);
          } catch (error) {
            if (error.status === 401) {
              try {
                setUser((await request('refresh', {})).user);
              } catch (refreshError) {
                if (refreshError.status !== 401) setMessage('Unable to restore the session.');
              }
            } else setMessage('Unable to reach the service.');
          }
        }
      } catch {
        setMessage('Unable to connect to the service. Reload to try again.');
      } finally {
        setBusy(false);
      }
    })();
  }, []);
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      if (mode === 'login') setUser((await request('login', { identifier, password })).user);
      if (mode === 'forgot') setMessage((await request('forgot-password', { identifier })).message);
      if (mode === 'reset') {
        await request('reset-password', { token: initialReset, newPassword: password });
        setMode('login');
        setMessage('Password changed. Sign in with your new password.');
      }
      setPassword('');
    } catch (error) {
      setMessage(error.message || 'Unable to complete request.');
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    setBusy(true);
    setMessage('');
    try {
      await request('logout', {});
      setUser(null);
    } catch {
      setMessage('Sign-out failed. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  if (user?.role === 'STUDENT') {
    return (
      <StudentPortal
        user={user}
        api={directoryRequest}
        download={downloadReport}
        onLogout={logout}
        loggingOut={busy}
      />
    );
  }

  if (user?.role === 'FACULTY') {
    return (
      <FacultyPortal
        user={user}
        api={directoryRequest}
        download={downloadReport}
        onLogout={logout}
        loggingOut={busy}
      />
    );
  }

  if (user?.role === 'ADMIN') {
    return (
      <AdminPortal
        user={user}
        api={directoryRequest}
        download={downloadReport}
        onLogout={logout}
        loggingOut={busy}
      />
    );
  }

  return (
    <main className={user ? 'page' : 'page auth-page'}>
      <section className={user ? 'card workspace' : 'card'} aria-labelledby="title">
        <header className="brand">
          <div className="logo">RAL</div>
          <div>
            <h1 id="title">RAL Online Attendance</h1>
            <p>Red Apple Learning</p>
          </div>
        </header>
        <div className="content">
          {user ? (
            <>
              <p className="eyebrow">{user.role}</p>
              <h2>Welcome, {user.name}</h2>
              {user.role !== 'STUDENT' && <Dashboard api={directoryRequest} />}
              <Reports role={user.role} download={downloadReport} />
              {['ADMIN', 'CEO'].includes(user.role) && <Audit api={directoryRequest} />}
              {user.role === 'ADMIN' ? (
                <>
                  <Directory api={directoryRequest} />
                  <Scheduling api={directoryRequest} />
                  <Today api={directoryRequest} role={user.role} userId={user.id} />
                </>
              ) : (
                <Today api={directoryRequest} role={user.role} userId={user.id} />
              )}
              <Issues api={directoryRequest} role={user.role} userId={user.id} />
              <button disabled={busy} onClick={logout}>
                Sign out
              </button>
            </>
          ) : (
            <>
              <p className="eyebrow">Online &amp; offline classes</p>
              <h2>
                {mode === 'login'
                  ? 'Sign in to your account'
                  : mode === 'forgot'
                    ? 'Reset your password'
                    : 'Choose a new password'}
              </h2>
              <form onSubmit={submit}>
                {mode !== 'reset' && (
                  <label>
                    Email or user ID
                    <input
                      required
                      autoComplete="username"
                      placeholder="e.g. STU-101 or name@example.com"
                      value={identifier}
                      onChange={e => setIdentifier(e.target.value)}
                    />
                  </label>
                )}
                {mode !== 'forgot' && (
                  <label>
                    {mode === 'reset' ? 'New password' : 'Password'}
                    <div className="password-field">
                      <input
                        required
                        type={showPassword ? 'text' : 'password'}
                        minLength={mode === 'reset' ? 12 : undefined}
                        autoComplete={mode === 'reset' ? 'new-password' : 'current-password'}
                        value={password}
                        onChange={e => setPassword(e.target.value)}
                      />
                      <button
                        type="button"
                        className="password-toggle"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        onClick={() => setShowPassword(prev => !prev)}
                      >
                        {showPassword ? <EyeOffIcon width={18} height={18} /> : <EyeIcon width={18} height={18} />}
                      </button>
                    </div>
                  </label>
                )}
                <button disabled={busy} type="submit">
                  {busy
                    ? 'Please wait…'
                    : mode === 'login'
                      ? 'Sign in'
                      : mode === 'forgot'
                        ? 'Send reset instructions'
                        : 'Update password'}
                </button>
              </form>
              {mode !== 'reset' && (
                <button
                  className="link"
                  type="button"
                  onClick={() => {
                    setMode(mode === 'login' ? 'forgot' : 'login');
                    setMessage('');
                  }}
                >
                  {mode === 'login' ? 'Forgot password?' : 'Back to sign in'}
                </button>
              )}
            </>
          )}
          {message && (
            <div className="notice" role="status">
              {message}
            </div>
          )}
        </div>
      </section>
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);
