/** Roles limit what someone can change, never which projects they see, so this is said before anyone is invited. */
export function InviteScope({ workspace }: { workspace: string }) {
  return <p className="max-w-[80ch] text-[13px] leading-relaxed text-[#8B93A1]"><span className="text-[#E6E9EE]">Everyone you invite can open every project in {workspace}, whatever their role.</span> To show a client one call or run, open it, press Share and send the link. If they need to sign in, create a separate workspace for that client and a new project in it, which counts toward your plan&apos;s project limit.</p>;
}
