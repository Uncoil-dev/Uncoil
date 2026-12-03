import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { AuthStage } from "@/components/auth/auth-stage";
import { LinkErrorScene } from "@/components/auth/status-scenes";

export default function AuthErrorPage() {
  return (
    <AuthStage
      scene={<LinkErrorScene />}
      eyebrow="Authentication status"
      title="That sign-in didn't go through."
      body="The workspace remains protected. Review the status and return through a valid sign-in path."
      sceneLabel="A broken link between your sign-in and your account"
    >
      <div><div className="mb-6 h-2 w-20 bg-[#f4d44d]" /><h2 className="font-pixel text-4xl tracking-[-0.06em]">Could not sign you in</h2><p className="mt-4 text-sm leading-6 text-black/55">The provider declined the request or the session expired. No account changes were made.</p><Link href="/sign-in" className="active-press mt-7 flex h-12 items-center justify-between bg-[#090909] px-4 font-mono text-[10px] uppercase tracking-[0.13em] text-white transition-colors hover:bg-[#f4d44d] hover:text-black">Try again <ArrowRight className="size-4" aria-hidden="true" /></Link></div>
    </AuthStage>
  );
}
