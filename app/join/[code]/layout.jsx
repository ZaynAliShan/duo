/** An invite link's preview in WhatsApp: an invitation, not the landing page. No name here — anyone who isn't
 *  signed in only learns that a code works (invite_preview), so the name stays in the message the link is sent with. */
const DESC = "Your person is waiting for you in Duo, a cozy little world just for the two of you. Tap to join 💛";
export const metadata = {
  title: "You're invited to Duo 💌",
  description: DESC,
  robots: { index: false },
  openGraph: { title: "You're invited to Duo 💌", description: DESC, images: [{ url: "/og.png", width: 1200, height: 630, alt: "Duo, a little world for two" }] },
  twitter: { card: "summary_large_image", title: "You're invited to Duo 💌", description: DESC, images: ["/og.png"] },
};
export default function JoinLayout({ children }) { return children; }
