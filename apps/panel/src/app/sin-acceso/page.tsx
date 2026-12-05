export default function NoAccessPage() {
  return (
    <main className="narrow">
      <div className="card">
        <h1>Sin acceso al panel</h1>
        <p>Esta cuenta no tiene permisos para el panel web. Si sos repartidor, usá la app de COVERY.</p>
        <form action="/auth/signout" method="post">
          <button type="submit" className="btn btn-secondary">
            Salir
          </button>
        </form>
      </div>
    </main>
  );
}
