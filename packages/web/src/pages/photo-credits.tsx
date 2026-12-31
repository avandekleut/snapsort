import { Link } from '@tanstack/react-router';
import { PHOTO_CREDITS } from '@/lib/photo-credits';

export function PhotoCreditsPage() {
  return (
    <main className="flex max-w-xl flex-col gap-4 py-4 text-sm leading-relaxed">
      <h1 className="text-2xl font-semibold tracking-tight">Photo credits</h1>
      <p>
        The photos on the sample lists come from Wikimedia Commons and are free
        to use. We cropped and resized them.
      </p>
      <ul className="flex flex-col gap-2">
        {PHOTO_CREDITS.map((p) => (
          <li key={p.picture}>
            <a
              href={p.source}
              target="_blank"
              rel="noreferrer"
              className="underline"
            >
              {p.label}
            </a>{' '}
            by {p.author} ({p.licence})
          </li>
        ))}
      </ul>
      <Link to="/privacy" className="text-muted-foreground underline">
        Back to Privacy
      </Link>
    </main>
  );
}
