export default function HomePage() {
  return (
    <main className="shell">
      <header className="topbar">
        <span className="brand">InstallPass</span>
        <span className="status">Concept / MVP scaffold</span>
      </header>
      <section className="hero">
        <p className="eyebrow">FIELD SERVICE & ASSET LIFECYCLE</p>
        <h1>Every installation.<br />One operational history.</h1>
        <p className="intro">
          A workspace concept for connecting customers, sites, equipment,
          installations, technicians, and maintenance records.
        </p>
        <div className="notice">
          This is an early development scaffold. Core product workflows are not implemented yet.
        </div>
      </section>
    </main>
  );
}