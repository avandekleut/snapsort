import { Link } from '@tanstack/react-router';
import { SOURCE_URL } from '@/lib/source-url';

/** The privacy and source links at the foot of a page. */
export function Footer() {
  return (
    <footer className="mt-auto flex shrink-0 justify-center gap-4 pt-10 text-xs text-muted-foreground">
      <Link to="/privacy" className="hover:text-foreground hover:underline">
        Privacy
      </Link>
      <a
        href={SOURCE_URL}
        target="_blank"
        rel="noreferrer"
        className="hover:text-foreground hover:underline"
      >
        Source on GitHub
      </a>
    </footer>
  );
}
