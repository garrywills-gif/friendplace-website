import { cms } from '@/lib/api';
import FAQAccordion from '@/components/FAQAccordion';

export const metadata = {
  title: 'Finding Friends & Making New Friends — FAQs',
  description: 'How to meet new people, find friends near you and make friends as an adult. Answers about FriendPlace, an Australian friendship app available now on iPhone, iPad and Android.',
  alternates: { canonical: '/faqs' },
};

const FINDING_FRIENDS_FAQS = [
  { q: 'How do I find friendship groups near me?', a: 'Look for social groups through local libraries, community centres, council activity listings or clubs built around an interest you enjoy. Check where and how often they meet, whether newcomers are welcome and any costs before joining. FriendPlace is available now to help adults discover local groups and events, with friends, not dating, at the centre.' },
  { q: 'Where can I meet new people in my area?', a: 'Try your local library, community centre, walking groups, hobby clubs or volunteering. A regular activity gives you a shared interest and a chance to see familiar faces again. Start with a friendly hello and, if you enjoy chatting, suggest meeting at the next activity. FriendPlace is available now to help adults meet new people nearby through conversation, groups and local plans.' },
  { q: 'How do I make friends near me?', a: 'Start with local activities you enjoy: a walking group, library event, community class, volunteering or a regular coffee catch-up. Seeing the same people again gives conversation a chance to grow. FriendPlace helps adults in Australia discover local people, groups and events. Download the app for iPhone, iPad or Android and create your account to get started.' },
  { q: 'How can I make new friends as an adult?', a: 'Choose an activity you would enjoy even before you know anyone, turn up regularly and start with a small hello. Ask about a shared interest, then suggest another walk or coffee if you both enjoy the conversation. Finding new friends can take time, so there is no need to rush or feel that every introduction must become a close friendship.' },
  { q: 'Where can I find friends after moving to a new area?', a: 'Local libraries, community centres, hobby groups and volunteering are useful places to begin. Pick a recurring activity that fits your routine so you can get to know familiar faces. Our friendship guides include practical ideas for meeting new people after moving, and FriendPlace is available now to support everyday local connection.' },
  { q: 'Do I need the FriendPlace app to join groups?', a: 'Yes. Download FriendPlace from the Apple App Store or Google Play to join groups, visit the FP Café and chat with members. The app is available now. If you registered on this website earlier, use the same email address when joining in the app to keep your member number.' },
];

const DEFAULT_FAQS = [
  { q: 'What is FriendPlace?', a: 'FriendPlace is a warm community app for making real, everyday friendships — local coffee catch-ups, hobby groups and community events. It is not a dating app.' },
  { q: 'Is it really free?', a: 'Yes, FriendPlace is free for members and will always have a free tier. Down the track, local businesses may pay to run community-friendly sponsored events, listings or partnerships (think a café hosting a book club) — but that is separate from the member experience, and we will never sell your personal data or fill the app with ads.' },
  { q: 'How is FriendPlace different from Facebook or Meetup?', a: "We're smaller, warmer and focused on real life. There are no likes, no infinite scroll, no algorithm optimising your engagement. Just gentle nudges toward genuine belonging." },
  { q: 'Is FriendPlace safe?', a: 'Every member is verified, and we have a real human moderation team. You can report or block anyone with one tap. Community guidelines are enforced firmly but kindly.' },
  { q: 'Who runs FriendPlace?', a: 'A small Australian team based in New South Wales, backed by Founding Members like you. We are member-supported, not investor-owned.' },
  { q: 'Where can I download FriendPlace?', a: 'FriendPlace is available now on the Apple App Store for iPhone and iPad, and on Google Play for Android. Use the Download FriendPlace button below to choose your store and get started.' },
  { q: 'What data do you collect?', a: 'The minimum to run the app safely: name, email, suburb, and what you post yourself. Full details in our Privacy Policy.' },
  { q: 'How do I become a Founding Member?', a: 'All 250 Founding Member places have been filled. You can still join FriendPlace for free by downloading the app. Founding Members keep their permanent badge; if you registered earlier, use the same email address when joining in the app.' },
];

export default async function FAQsPage() {
  const data = await cms.faqs();
  const existing = data?.faqs && data.faqs.length > 0 ? data.faqs : DEFAULT_FAQS;
  const questions = new Set(FINDING_FRIENDS_FAQS.map(item => item.q.toLowerCase()));
  const items = [...FINDING_FRIENDS_FAQS, ...existing.filter(item => !questions.has(item.q.toLowerCase()))];

  return (
    <>
      <section style={{ background: '#0A2540', color: '#FFFFFF', padding: '80px 0 72px', textAlign: 'center' }}>
        <div className="container">
          <div style={{
            textTransform: 'uppercase', letterSpacing: '0.15em', fontSize: 12,
            fontWeight: 800, color: '#5EEAD4', marginBottom: 12,
          }}>FAQs</div>
          <h1 style={{ color: '#FFFFFF', maxWidth: 720, margin: '0 auto' }}>Finding friends: your questions answered.</h1>
        </div>
      </section>

      <section style={{ padding: '80px 0', background: '#FEFCF8' }}>
        <div className="container" style={{ maxWidth: 820 }}>
          <FAQAccordion faqs={items} />
          <p style={{ textAlign: 'center', marginTop: 32 }}>
            <a href="/#download" style={{ display: 'inline-block', background: '#0F766E', color: '#FFFFFF', padding: '14px 24px', borderRadius: 12, fontWeight: 700 }}>Download FriendPlace →</a>
          </p>
          <p style={{ textAlign: 'center', marginTop: 48, color: '#475569', fontSize: 16 }}>
            Something else on your mind? <a href="/contact" style={{ color: '#14B8A6', fontWeight: 700 }}>Get in touch →</a>
          </p>
        </div>
      </section>
    </>
  );
}
