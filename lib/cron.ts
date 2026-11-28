/** Mesmo segredo para todos os endpoints chamados pelo GitHub Actions. */
export function cronAuthorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  return Boolean(secret && request.headers.get("authorization") === `Bearer ${secret}`);
}
