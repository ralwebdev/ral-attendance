import React from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

function App() {
  return <main className="page"><section className="card" aria-labelledby="title">
    <header className="brand"><div className="logo">RAL</div><div><h1 id="title">RAL Online Attendance</h1><p>Red Apple Learning</p></div></header>
    <div className="content"><p className="eyebrow">Online &amp; offline classes</p><h2>Attendance &amp; Class Alerts</h2><p>The portal is being prepared. Sign-in and class management will be available after their implementation and review.</p><div className="notice" role="status">Sign-in is not yet available.</div></div>
  </section></main>;
}

createRoot(document.getElementById('root')).render(<App />);
