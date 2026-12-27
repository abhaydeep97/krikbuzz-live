import { Link } from 'react-router-dom';

export default function NotFound() {
  return (
    <div className="mx-auto max-w-md py-20 text-center">
      <div className="font-display text-6xl font-extrabold text-accent-green">404</div>
      <h1 className="mt-2 font-display text-xl font-bold text-text-primary">Page not found</h1>
      <p className="mt-2 text-sm text-text-muted">
        The pitch you are looking for does not exist.
      </p>
      <Link
        to="/"
        className="mt-6 inline-flex rounded-xl bg-accent-green px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400"
      >
        Go Home
      </Link>
    </div>
  );
}
