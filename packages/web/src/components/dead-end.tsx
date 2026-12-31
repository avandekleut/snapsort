import { Link } from '@tanstack/react-router';
import { Footer } from '@/components/footer';
import { Button } from '@/components/ui/button';

/** A page with nothing to show: says why, and leads back to the lists. */
export function DeadEnd({ children }: { children: string }) {
  return (
    <>
      <main className="flex flex-col items-center gap-4 py-16 text-center">
        <p className="text-muted-foreground">{children}</p>
        <Link to="/">
          <Button variant="outline">Your lists</Button>
        </Link>
      </main>
      <Footer />
    </>
  );
}
