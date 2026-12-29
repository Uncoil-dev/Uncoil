import { redirect } from "next/navigation";
import { settingsHref } from "@/lib/settings-pages";

export default function MembersPage() {
  redirect(settingsHref(null, "members"));
}
