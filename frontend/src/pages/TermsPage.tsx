import { LegalLayout } from "../components/LegalLayout";
import { CONTACT_EMAIL } from "../lib/pricing";

export function TermsPage() {
  const mail = <a href={`mailto:${CONTACT_EMAIL}`} className="link">{CONTACT_EMAIL}</a>;
  return (
    <LegalLayout title="Terms of Service" updated="December 24, 2026">
      <p>
        These terms are an agreement between you and Jack McIntyre, who runs LinkTrace ("we", "us"). By
        creating an account you agree to them. If you don't agree, please don't use LinkTrace.
      </p>

      <h2>Your account</h2>
      <p>
        You need to be at least 16 and give a real email address. Keep your password safe; you're
        responsible for what happens under your account.
      </p>

      <h2>Free trial</h2>
      <p>
        New accounts get a <strong>14-day free trial</strong>. You add a card when you sign up. If you don't
        cancel before the trial ends, your card is charged the price shown at checkout and your subscription
        renews every month. We'll email you before the trial ends. Each person gets one free trial.
      </p>

      <h2>Subscription and price</h2>
      <ul>
        <li>LinkTrace is billed monthly, in advance, through Stripe. Sales tax is added where required.</li>
        <li>
          <strong>Founding price:</strong> the first 1,000 members pay $4.99 a month. That price stays the same
          for as long as your subscription stays active. If you cancel and come back later, the regular price
          applies.
        </li>
        <li>The regular price is $7.99 a month. If we ever change it, we'll email you at least 30 days before your next charge.</li>
      </ul>

      <h2>Cancelling</h2>
      <p>
        Cancel anytime in Settings → Billing, in a couple of clicks. You keep full access until the end of
        the period you've paid for, and you won't be charged again. We don't refund partial months, except
        where the law requires it.
      </p>

      <h2>If your subscription ends</h2>
      <p>
        Your account becomes read-only: you can still sign in, see everything and download it, but you can't
        add or change anything until you subscribe again. We don't delete your data unless you ask us to.
      </p>

      <h2>Your content</h2>
      <p>
        What you put into LinkTrace is yours. You give us permission to store and process it only to run the
        service for you. You're responsible for having the right to store the details of the people you add,
        and for using them lawfully.
      </p>

      <h2>Acceptable use</h2>
      <p>
        Don't use LinkTrace to send spam, harass anyone, break the law, or attack, overload or reverse-engineer
        the service. We may suspend accounts that do.
      </p>

      <h2>Availability and changes</h2>
      <p>
        We work to keep LinkTrace running and your data safe, but the service is provided "as is", without
        guarantees that it will always be available or error-free. We may improve or change features. If we
        ever shut LinkTrace down, we'll give you at least 30 days' notice to export your data.
      </p>

      <h2>Limitation of liability</h2>
      <p>
        To the extent the law allows, we aren't liable for indirect or consequential losses, and our total
        liability to you is limited to what you paid us in the 12 months before the claim.
      </p>

      <h2>Governing law</h2>
      <p>These terms are governed by the laws of the Commonwealth of Pennsylvania, USA.</p>

      <h2>Changes to these terms</h2>
      <p>If we change these terms in a meaningful way, we'll update the date above and email you first.</p>

      <h2>Contact</h2>
      <p>Questions: {mail}.</p>
    </LegalLayout>
  );
}
