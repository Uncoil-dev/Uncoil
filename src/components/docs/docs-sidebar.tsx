import Link from "next/link";

type DocsSidebarItem = { slug: string; title: string; section: string };

const LABEL = "font-mono text-[10px] uppercase tracking-[0.16em]";

/** Every guide by group, down the left edge of a guide page. On small screens it folds into one row. */
export function DocsSidebar({ docs, activeSlug }: { docs: DocsSidebarItem[]; activeSlug?: string }) {
  return (
    <aside className="border-b-2 border-[#090909] bg-[#eceae3] lg:sticky lg:top-16 lg:h-[calc(100vh-9rem)] lg:self-start lg:overflow-y-auto lg:border-b-0">
      <details className="group lg:hidden">
        <summary className={`flex min-h-14 cursor-pointer list-none items-center justify-between px-5 ${LABEL}`}>
          <span>All guides</span>
          <span className="text-base transition-transform group-open:rotate-45 motion-reduce:transition-none" aria-hidden="true">+</span>
        </summary>
        <DocsNavigation docs={docs} activeSlug={activeSlug} />
      </details>
      <div className="hidden py-8 pl-10 pr-6 lg:block">
        <Link href="/docs" className="block font-pixel text-2xl leading-none tracking-[-0.06em] hover:underline">
          All guides
        </Link>
        <DocsNavigation docs={docs} activeSlug={activeSlug} />
      </div>
    </aside>
  );
}

function DocsNavigation({ docs, activeSlug }: { docs: DocsSidebarItem[]; activeSlug?: string }) {
  const sections = [...new Set(docs.map((doc) => doc.section))];
  return (
    <nav aria-label="Guides" className="px-5 pb-6 lg:mt-6 lg:px-0 lg:pb-0">
      {sections.map((section) => (
        <div key={section} className="border-t-2 border-[#090909] py-5">
          <p className={`text-[#090909]/60 ${LABEL}`}>{section}</p>
          <ul className="mt-3 space-y-1">
            {docs
              .filter((doc) => doc.section === section)
              .map((doc) => (
                <li key={doc.slug}>
                  <Link href={`/docs/${doc.slug}`} aria-current={doc.slug === activeSlug ? "page" : undefined} className={`block py-1 text-sm leading-5 ${doc.slug === activeSlug ? "-mx-2 bg-[#f4d44d] px-2 font-medium text-[#090909]" : "text-[#090909]/70 transition-colors hover:text-[#090909] hover:underline"}`}>
                    {doc.title}
                  </Link>
                </li>
              ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}
