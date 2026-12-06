import { redirect } from "next/navigation";

/* Memories became Our scrapbook (6 Dec 2026). Old links and home-screen shortcuts still land in the right place. */
export default function MemsMoved() {
  redirect("/scrapbook");
}
