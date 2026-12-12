export const dynamic = "force-static";

export function GET() {
  return Response.json({ signedIn: false, available: false });
}
