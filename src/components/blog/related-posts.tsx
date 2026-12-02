import { getPublishedPosts } from "@/lib/markdoc-blog";
import { selectRelatedPosts } from "@/lib/related-posts";
import { ArrowRight } from "lucide-react";
import Link from "next/link";

export function RelatedPosts({
  posts,
  currentSlug,
  categories,
  heading = "Related posts",
}: {
  posts?: string[] | null;
  currentSlug: string;
  categories: string[];
  heading?: string;
}) {
  const related = selectRelatedPosts({
    posts: getPublishedPosts(),
    preferredSlugs: posts,
    currentSlug,
    categories,
  });
  if (!related.length) return null;

  return (
    <section className="mt-16" aria-label={heading}>
      <h2 className="font-pixel text-[clamp(1.9rem,3.4vw,3.25rem)] leading-[0.92] tracking-[-0.06em]">{heading}</h2>
      <ul className="mt-8 grid border-l-2 border-t-2 border-[#090909] md:grid-cols-3">
        {related.map((post) => (
          <li key={post.id} className="border-b-2 border-r-2 border-[#090909]">
            <Link
              href={`/blog/${post.slug}`}
              className="group flex h-full flex-col p-6 transition-colors duration-300 hover:bg-[#090909] hover:text-[#eceae3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909] md:min-h-[14rem]"
            >
              <span className="font-mono text-[10px] uppercase tracking-[0.16em] opacity-60">
                {(post.categories[0] ?? "note").replace(/-/g, " ")}
              </span>
              <span className="mt-4 block text-balance font-pixel text-[1.45rem] leading-[1.02] tracking-[-0.05em]">{post.title}</span>
              <span className="mt-auto flex items-center gap-2 pt-8 font-mono text-[10px] uppercase tracking-[0.16em]">
                Read it <ArrowRight className="size-4 transition-transform group-hover:translate-x-1 motion-reduce:transition-none" aria-hidden="true" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
