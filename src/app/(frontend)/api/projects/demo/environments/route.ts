import { NextResponse } from "next/server";
import { demoEnvironments } from "@/lib/demo/demo-queries";

// The public demo project's environments, for the environment switch (see the traces route).
export function GET() {
  return NextResponse.json({ environments: demoEnvironments() });
}
