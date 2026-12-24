/** Leave the app for another site (Stripe). Its own module so tests can replace it. */
export function redirectTo(url: string): void {
  window.location.assign(url);
}
