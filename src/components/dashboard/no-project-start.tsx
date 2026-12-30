"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useMutation } from "convex/react";
import { api } from "convex/_generated/api";
import { ArrowRight } from "lucide-react";
import { SampleRunCard } from "@/components/dashboard/sample-run-card";
import { ActionBar, SETUP_BOX, SetupHeading } from "@/components/onboarding/setup-frame";
import { ProjectNameField, STARTER_PROJECT_NAME } from "@/components/onboarding/project-name-field";
import { AccountPlanBar } from "@/components/dashboard/hub/account-plan-bar";
import { setOneTimeApiKey } from "@/lib/onboarding-client-state";
import { authClient } from "@/lib/auth-client";
import { firstName } from "@/lib/first-name";
import { projectCreateError, projectNameError } from "@/lib/project-errors";
import { CHECK_EMAIL_PATH } from "@/components/auth/confirm-email";

const PROJECT_ID_STORAGE_KEY = "uncoil.onboarding.projectId";
const PROJECT_NAME_STORAGE_KEY = "uncoil.onboarding.projectName";
const LAST_PROJECT_STORAGE_KEY = "uncoil.lastProjectId";

/** Start screen for a signed-in account with no project: one name and one button make a project and go to the connect step, beside a sample of what they will see.
 * `onCreating` tells the page around it to stay put until this one has opened the connect step. */
export function NoProjectStart({ onCreating }: { onCreating?: (creating: boolean) => void }) {
  const router = useRouter();
  const createProject = useMutation(api.projects.createProject);
  const [name, setName] = useState(STARTER_PROJECT_NAME);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { data: session } = authClient.useSession();
  const unconfirmed = session?.user.emailVerified === false;

  // A project needs a confirmed email, so an unconfirmed account goes to the confirm screen first.
  useEffect(() => {
    if (unconfirmed) router.replace(CHECK_EMAIL_PATH);
  }, [router, unconfirmed]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const trimmed = name.trim();
    const problem = projectNameError(trimmed);
    if (problem) return setError(problem);
    setBusy(true);
    onCreating?.(true);
    setError("");
    try {
      const result = await createProject({ name: trimmed });
      setOneTimeApiKey(result.plaintextApiKey);
      window.sessionStorage.setItem(PROJECT_ID_STORAGE_KEY, result.projectId);
      window.sessionStorage.setItem(PROJECT_NAME_STORAGE_KEY, result.name);
      window.localStorage.setItem(LAST_PROJECT_STORAGE_KEY, result.projectId);
      router.push("/onboarding/install");
    } catch (err) {
      const failure = projectCreateError(err, "Could not create the project. Try again.");
      if (failure.code === "email_not_verified") return router.replace(CHECK_EMAIL_PATH);
      setError(failure.message);
      setBusy(false);
      onCreating?.(false);
    }
  }

  const person = firstName(session?.user.name);

  return (
    <main className="mx-auto flex min-h-[80svh] w-full max-w-[1120px] flex-col justify-center px-5 py-10 font-sans lg:px-8" data-testid="no-project-start">
      <div className="mb-8 empty:hidden"><AccountPlanBar hideFree /></div>
      <div className="@container">
        <div className="mx-auto grid max-w-[560px] grid-cols-[minmax(0,1fr)] gap-10 @min-[880px]:max-w-none @min-[880px]:grid-cols-2 @min-[880px]:items-center @min-[880px]:gap-14">
          <section>
            <SetupHeading title={person ? `Welcome, ${person}` : "Welcome to Uncoil"} line="Connect your agent and see every step it takes, and the first one that broke." />
            <form onSubmit={(event) => void create(event)} className={`${SETUP_BOX} mt-7`}>
              <div className="px-6 pb-6 pt-[22px]">
                <ProjectNameField value={name} onChange={setName} disabled={busy} error={error} />
              </div>
              <ActionBar type="submit" disabled={busy} title={busy ? "Creating..." : "Create my first project"} note="Next, you paste one prompt into your coding agent." icon={<ArrowRight />} />
            </form>
          </section>
          <SampleRunCard />
        </div>
      </div>
    </main>
  );
}
