import { LegalLayout } from "../components/LegalLayout";
import { CONTACT_EMAIL } from "../lib/pricing";

export function PrivacyPage() {
  const mail = <a href={`mailto:${CONTACT_EMAIL}`} className="link">{CONTACT_EMAIL}</a>;
  return (
    <LegalLayout title="Privacy Policy" updated="December 27, 2026">
      <p>
        LinkTrace is run by Jack McIntyre in Pennsylvania, USA ("we", "us"). This page explains what we
        collect when you use linktrace.org, why, and what you can do about it. The short version: we keep
        what you put in so the app can work, we use a few service providers to run it, and we never sell
        your data or show you ads.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li><strong>Your account:</strong> email address, a securely hashed password, and your name if you add it.</li>
        <li><strong>What you enter:</strong> the people you add, their details, your notes, interactions and follow-up dates, and any spreadsheet you import.</li>
        <li><strong>Billing:</strong> your subscription status and dates. Card details go straight to Stripe; we never see or store your full card number.</li>
        <li><strong>Usage events:</strong> simple records such as "a person was added", tied to your account id. They never contain names, emails or note text.</li>
        <li><strong>Technical logs:</strong> standard server logs (IP address, browser, time of request) used for security and fixing problems.</li>
      </ul>

      <h2>How we use it</h2>
      <p>
        To run LinkTrace for you: show your people and timelines, send the reminder emails you turn on,
        bill your subscription, keep the service secure, and improve the product. We do not sell, rent or
        share your data for advertising.
      </p>

      <h2>Service providers</h2>
      <p>These companies process data on our behalf, only to provide the service:</p>
      <ul>
        <li><strong>Amazon Web Services</strong> hosts the app and database in the United States.</li>
        <li><strong>Cloudflare</strong> carries traffic to the site, protects it from attacks, and counts visits
          (pages viewed, referring sites and countries).</li>
        <li><strong>Stripe</strong> handles payments, invoices and tax.</li>
        <li><strong>Resend</strong> sends reminder and account emails.</li>
        <li>
          If you paste a LinkedIn link to fill in someone's details, that public profile link may be sent to
          a profile lookup provider.
        </li>
      </ul>

      <h2>Cookies and storage</h2>
      <p>
        We don't use advertising or tracking cookies. Your browser stores a sign-in token so you stay logged
        in. Stripe's checkout page sets its own cookies to prevent fraud.
      </p>

      <h2>Your choices</h2>
      <ul>
        <li>Download everything you've added as a spreadsheet from Settings at any time, even after your subscription ends.</li>
        <li>Turn reminder emails off with one click.</li>
        <li>Ask us to correct or delete your account and data by emailing {mail}. We delete it within 30 days, except records we must keep for tax or legal reasons.</li>
      </ul>

      <h2>How long we keep data</h2>
      <p>
        We keep your data while your account exists. If your subscription ends, your data stays (read-only)
        so you can come back or export it, until you ask us to delete it.
      </p>

      <h2>Security</h2>
      <p>
        Data is encrypted in transit, passwords are hashed, and every release is scanned for known
        vulnerabilities before it ships. No system is perfectly secure, and we'll tell you promptly if a
        breach affects your data.
      </p>

      <h2>Children</h2>
      <p>LinkTrace is not meant for anyone under 16, and we don't knowingly collect their data.</p>

      <h2>Changes</h2>
      <p>If we change this policy in a meaningful way, we'll update the date above and email you.</p>

      <h2>Contact</h2>
      <p>Questions about privacy: {mail}.</p>
    </LegalLayout>
  );
}
