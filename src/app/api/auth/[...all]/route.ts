import { getAuth } from "@/lib/server/auth";

/** Better Auth's endpoints: magic links, codes, GitHub and Google callbacks, sessions, sign-out. */
async function handle(request: Request) {
  return (await getAuth()).handler(request);
}

export { handle as GET, handle as POST };
