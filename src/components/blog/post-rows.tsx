import Link from "next/link";

export type ListPost = {
  slug: string;
  title: string;
  excerpt: string;
  /** Publication date, written out for people. */
  label: string;
  minutes: number;
  categories: string[];
  image?: string;
  alt?: string;
};

/** A topic slug as a reader sees it: "cost-management" becomes "Cost management". */
export const topicName = (slug: string) => {
  const words = slug.replace(/-/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** The anchor of a topic's shelf on the blog's front page. */
export const topicId = (slug: string) => `topic-${slug}`;

/**
 * Articles as ruled rows in two columns, set like the homepage's questions: date, title in the
 * pixel face, minutes. The title gets the same yellow underline as an open question on hover.
 */
export function PostRows({ posts, className = "" }: { posts: readonly ListPost[]; className?: string }) {
  return (
    <ul className={`grid items-start gap-x-12 border-t border-[#090909] md:grid-cols-2 ${className}`}>
      {posts.map((p) => (
        <li key={p.slug} className="border-b border-black/25">
          <Link href={`/blog/${p.slug}`} className="group grid min-h-16 grid-cols-[5.75rem_minmax(0,1fr)_auto] items-baseline gap-3 py-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]">
            <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-black/50">{p.label}</span>
            <span className="font-pixel text-[clamp(1.1rem,1.5vw,1.35rem)] leading-[1.12] tracking-[-0.04em]">
              <span className="bg-[linear-gradient(#f4d44d,#f4d44d)] bg-[length:0%_45%] bg-left-bottom bg-no-repeat box-decoration-clone transition-[background-size] duration-300 group-hover:bg-[length:100%_45%] group-focus-visible:bg-[length:100%_45%] motion-reduce:transition-none">{p.title}</span>
            </span>
            <span className="font-mono text-[10px] tabular-nums text-black/50">{p.minutes} min</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
