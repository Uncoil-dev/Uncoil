import { H2 } from "@/components/marketing/home/ui";
import { LeadForm } from "@/components/marketing/lead-form";
import { CLOCK, ENVELOPE, PERSON, PixelIcon } from "./contact-icons";

/** What happens after the form is sent, as the page already promises it. */
const NEXT = [
  { icon: ENVELOPE, title: "It reaches the team", text: "Your note goes to the team that builds Uncoil." },
  { icon: PERSON, title: "We route it", text: "It goes to the person who owns the answer." },
  { icon: CLOCK, title: "We reply", text: "Usually within one business day." },
] as const;

/**
 * Can I just write? The heading and a short dark list of what happens next on the left, the form
 * on a cream sheet on the right.
 */
export function LeaveNote() {
  return (
    <section className="px-5 py-16 md:px-10 md:py-24" aria-labelledby="contact-write">
      <div className="mx-auto grid w-full max-w-[1280px] gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
        <div className="flex flex-col">
          <h2 id="contact-write" className={`max-w-[10ch] ${H2}`}>Rather just write?</h2>
          <p className="mt-6 max-w-[38ch] text-base leading-7 text-[#090909]/75 md:text-lg md:leading-8">Tell us enough to route it to the right person. No call needed.</p>
          <ol className="mt-10 bg-[#090909] p-6 text-[#eceae3]">
            {NEXT.map((n, i) => (
              <li key={n.title} className={`grid grid-cols-[1.75rem_1fr] gap-x-4 ${i ? "mt-5 border-t border-[#eceae3]/15 pt-5" : ""}`}>
                <PixelIcon icon={n.icon} line="#eceae3" className="mt-0.5 size-7" />
                <span>
                  <span className="block text-base font-medium">{n.title}</span>
                  <span className="mt-1 block text-[15px] leading-6 text-[#eceae3]/65">{n.text}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
        <div className="lg:pt-2">
          <LeadForm />
        </div>
      </div>
    </section>
  );
}
