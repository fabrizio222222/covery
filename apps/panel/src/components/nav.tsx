import Link from 'next/link';

export function Nav({ title, links, userName }: { title: string; links: { href: string; label: string }[]; userName: string }) {
  return (
    <header className="nav">
      <strong className="brand">COVERY · {title}</strong>
      <nav>
        {links.map((l) => (
          <Link key={l.href} href={l.href}>
            {l.label}
          </Link>
        ))}
      </nav>
      <div className="nav-user">
        <span>{userName}</span>
        <form action="/auth/signout" method="post">
          <button type="submit" className="btn btn-secondary">
            Salir
          </button>
        </form>
      </div>
    </header>
  );
}
