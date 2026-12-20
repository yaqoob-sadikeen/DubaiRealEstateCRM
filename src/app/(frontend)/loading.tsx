// Shown while the CRM's data loads (Next.js streams this first): the outline of
// the app, so it feels instant on slow mobile data. Desktop shows the sidebar and
// cards; phones the top bar, cards and bottom bar (CSS decides which).

export default function Loading() {
  return (
    <div className="app-skeleton" role="status" aria-label="Loading the CRM">
      <aside className="app-skeleton__side" aria-hidden="true">
        <span className="skeleton-block app-skeleton__logo" />
        {Array.from({ length: 7 }, (_, index) => (
          <span className="skeleton-block app-skeleton__nav" key={index} />
        ))}
      </aside>
      <header className="app-skeleton__bar" aria-hidden="true">
        <span className="skeleton-block app-skeleton__logo" />
        <span className="skeleton-block app-skeleton__avatar" />
      </header>
      <main className="app-skeleton__main" aria-hidden="true">
        <span className="skeleton-block app-skeleton__title" />
        <div className="app-skeleton__stats">
          {Array.from({ length: 4 }, (_, index) => (
            <span className="skeleton-block app-skeleton__stat" key={index} />
          ))}
        </div>
        {Array.from({ length: 5 }, (_, index) => (
          <span className="skeleton-block app-skeleton__card" key={index} />
        ))}
      </main>
      <nav className="app-skeleton__tabs" aria-hidden="true">
        {Array.from({ length: 5 }, (_, index) => (
          <span className="skeleton-block app-skeleton__tab" key={index} />
        ))}
      </nav>
    </div>
  )
}
