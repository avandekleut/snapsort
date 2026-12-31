import { Link } from '@tanstack/react-router';

export function PrivacyPage() {
  return (
    <main className="flex max-w-xl flex-col gap-4 py-4 text-sm leading-relaxed">
      <h1 className="text-2xl font-semibold tracking-tight">Privacy</h1>
      <p>
        snapsort keeps what you give it so you can come back to your lists, and
        nothing else.
      </p>

      <Section title="What we store">
        <ul className="list-disc pl-5">
          <li>
            Your lists: their names, items, details and links to pictures, and
            the pictures you upload.
          </li>
          <li>Your rankings of those lists.</li>
          <li>
            Your email address, only if you sign in. You don’t need one to make
            and rank lists.
          </li>
        </ul>
      </Section>

      <Section title="Cookies">
        <p>
          One cookie keeps your lists yours: it holds a random ID that says
          which lists are yours. It is set when you first make or join a list
          (or ask to sign in), not just by looking. A second, short-lived cookie
          (15 minutes) exists only while you sign in by email, so that only the
          browser that asked for a sign-in link can use it. Both are needed for
          the service you asked for, so there is no cookie banner. The app also
          keeps small preferences and recent undo history in your browser’s own
          storage on your device.
        </p>
      </Section>

      <Section title="IP addresses">
        <p>
          To stop abuse, we count new visitors and wrong invite codes per IP
          address. Those counts are deleted automatically, usually within a few
          hours and at most a few days.
        </p>
      </Section>

      <Section title="No trackers">
        <p>
          No advertising, no analytics that follow you, and no third-party
          scripts. If a list item links to a picture on another website, that
          website can see your IP address when the picture loads. Pictures on
          the sample lists are served by snapsort (
          <Link to="/photo-credits" className="underline">
            Photo credits
          </Link>
          ).
        </p>
      </Section>

      <Section title="Where it lives">
        <p>
          Your data is stored with Amazon Web Services (a database for lists and
          rankings, file storage for pictures, and email delivery for sign-in
          messages). Sign-in links and codes expire after 15 minutes and are
          stored only as hashes.
        </p>
        <p>
          If an email to you bounces or you mark it as spam, we keep a scrambled
          (hashed) copy of the address so we don’t email it again. Mail you send
          us is forwarded to our inbox, and Amazon keeps a copy for 30 days.
        </p>
      </Section>

      <Section title="Deleting your data">
        <p>
          The{' '}
          <Link to="/account" className="underline">
            account page
          </Link>{' '}
          has a “Delete my account” button. It permanently deletes your email
          address, all your lists, rankings and images. It works the same if you
          never signed in: it deletes what this browser made. It can’t be
          undone.
        </p>
      </Section>

      <Section title="Contact">
        <p>
          Questions about your data:{' '}
          <a href="mailto:hello@snapsort.page" className="underline">
            hello@snapsort.page
          </a>
        </p>
      </Section>

      <Link to="/" className="text-muted-foreground underline">
        Back to your lists
      </Link>
    </main>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-1">
      <h2 className="text-base font-medium">{title}</h2>
      {children}
    </section>
  );
}
