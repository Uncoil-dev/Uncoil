import Markdoc from "@markdoc/markdoc";
import React from "react";

import { BlogCodeBlock } from "@/components/blog/blog-code-block";
import { BlogImage } from "@/components/blog/blog-image-lightbox";
import { ContextBudgetCalculator } from "@/components/blog/context-budget-calculator";
import { CostPerTaskCalculator } from "@/components/blog/cost-per-task-calculator";
import { EvalSourceExplorer, EvalSourceOption } from "@/components/blog/eval-source-explorer";
import { FailureModeExplorer, FailureModeOption } from "@/components/blog/failure-mode-explorer";
import { LayerScenario, LayerScenarioQuiz } from "@/components/blog/layer-scenario-quiz";
import { ReleaseReadinessChecklist } from "@/components/blog/release-readiness-checklist";
import { RolloutStrategyPicker } from "@/components/blog/rollout-strategy-picker";
import { RubricSelector, RubricSelectorOption } from "@/components/blog/rubric-selector";
import { SloDesignWorksheet } from "@/components/blog/slo-design-worksheet";
import { TopologyPicker } from "@/components/blog/topology-picker";
import { ToolPermissionMatrix } from "@/components/blog/tool-permission-matrix";
import { CompareBars } from "@/components/blog/compare-bars";
import { FlowSteps } from "@/components/blog/flow-steps";
import { MiniTrace } from "@/components/blog/mini-trace";
import { StepThrough } from "@/components/blog/step-through";
import { RedactionDemo } from "@/components/blog/redaction-demo";
import { TickList } from "@/components/blog/tick-list";
import { FieldToggle } from "@/components/blog/field-toggle";
import { StackedChart } from "@/components/blog/stacked-chart";
import { TraceFieldExplorer } from "@/components/blog/trace-field-explorer";
import { slugifyBlogHeading, type BlogPost } from "@/lib/markdoc-blog";

function textFromChildren(value: React.ReactNode): string {
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map(textFromChildren).join("");
  if (React.isValidElement(value)) {
    return textFromChildren((value as React.ReactElement<{ children?: React.ReactNode }>).props.children);
  }
  return "";
}

function BlogH2({ children, id }: { children?: React.ReactNode; id?: string }) {
  return <h2 id={id ?? slugifyBlogHeading(textFromChildren(children))}>{children}</h2>;
}

function BlogH3({ children, id }: { children?: React.ReactNode; id?: string }) {
  return <h3 id={id ?? slugifyBlogHeading(textFromChildren(children))}>{children}</h3>;
}

function BlogHighlight({ children }: { children?: React.ReactNode }) {
  return <mark className="blog-highlight">{children}</mark>;
}

function EditorialPanel({
  eyebrow,
  title,
  body,
  tone = "yellow",
}: {
  eyebrow: string;
  title: string;
  body: string;
  tone?: "yellow" | "dark" | "paper";
}) {
  return (
    <aside className={`blog-editorial-panel blog-editorial-panel--${tone}`} aria-label={`${eyebrow}: ${title}`}>
      <p className="blog-editorial-panel__eyebrow">{eyebrow}</p>
      <p className="blog-editorial-panel__title">{title}</p>
      <p className="blog-editorial-panel__body">{body}</p>
    </aside>
  );
}

function TraceScenario({ title, prompt, outcome }: { title: string; prompt: string; outcome: string }) {
  return (
    <aside className="my-8 border border-black bg-[#f4d44d] p-5 text-black" aria-label={title}>
      <p className="font-mono text-[10px] uppercase tracking-[0.14em]">{title}</p>
      <p className="mt-3 text-lg font-medium">{prompt}</p>
      <details className="mt-4 border-t border-black/30 pt-3">
        <summary className="cursor-pointer font-mono text-xs uppercase tracking-[0.1em]">Reveal the trace signal</summary>
        <p className="mt-3 text-sm leading-6">{outcome}</p>
      </details>
    </aside>
  );
}

function FaqItem({ question, answer }: { question: string; answer: string }) {
  return (
    <details className="blog-faq-item">
      <summary>
        <span>{question}</span>
        <span className="blog-faq-item__icon" aria-hidden="true">+</span>
      </summary>
      <div className="blog-faq-item__answer">
        <p>{answer}</p>
      </div>
    </details>
  );
}

function BlogTable({ children, ...props }: React.TableHTMLAttributes<HTMLTableElement>) {
  return (
    <div className="blog-table-scroll" tabIndex={0} role="region" aria-label="Scrollable data table">
      <table {...props}>{children}</table>
    </div>
  );
}

export function MarkdocRichText({ content }: Pick<BlogPost, "content">) {
  return (
    <div className="markdoc-blog-richtext">
      {Markdoc.renderers.react(content, React, {
        components: {
          "trace-scenario": TraceScenario,
          "faq-item": FaqItem,
          highlight: BlogHighlight,
          "editorial-panel": EditorialPanel,
          "context-budget-calculator": ContextBudgetCalculator,
          "rollout-strategy-picker": RolloutStrategyPicker,
          "failure-mode-explorer": FailureModeExplorer,
          "failure-mode-option": FailureModeOption,
          "topology-picker": TopologyPicker,
          "release-readiness-checklist": ReleaseReadinessChecklist,
          "eval-source-explorer": EvalSourceExplorer,
          "eval-source-option": EvalSourceOption,
          "mini-trace": MiniTrace,
          "step-through": StepThrough,
          "tick-list": TickList,
          "field-toggle": FieldToggle,
          "redaction-demo": RedactionDemo,
          "compare-bars": CompareBars,
          "flow-steps": FlowSteps,
          "stacked-chart": StackedChart,
          "trace-field-explorer": TraceFieldExplorer,
          "rubric-selector": RubricSelector,
          "rubric-selector-option": RubricSelectorOption,
          "cost-per-task-calculator": CostPerTaskCalculator,
          "tool-permission-matrix": ToolPermissionMatrix,
          "slo-design-worksheet": SloDesignWorksheet,
          "layer-scenario-quiz": LayerScenarioQuiz,
          "layer-scenario": LayerScenario,
          img: BlogImage,
          h2: BlogH2,
          h3: BlogH3,
          pre: BlogCodeBlock,
          table: BlogTable,
        },
        resolveTagName: (name, components) =>
          typeof components === "function" ? components(name) : components[name] ?? name,
      })}
    </div>
  );
}
