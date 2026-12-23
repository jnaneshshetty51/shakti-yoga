import Hero from "@/components/Hero";
import TargetAudience from "@/components/TargetAudience";

// Pricing is per-visitor (₹ for India, $ for everyone else — resolved from the
// region cookie in <Programs>/<YogaTherapy>), so the homepage renders per request.
export const dynamic = "force-dynamic";

import Programs from "@/components/Programs";
import VideoSection from "@/components/VideoSection";
import WhyUs from "@/components/WhyUs";
import Founder from "@/components/Founder";
import ShaktiDifference from "@/components/ShaktiDifference";
import HowItWorks from "@/components/HowItWorks";
import YogaTherapy from "@/components/YogaTherapy";
import Stories from "@/components/Stories";
import GoogleReviews from "@/components/GoogleReviews";
import RecentUpdates from "@/components/RecentUpdates";
import AppDownload from "@/components/AppDownload";
import WorkshopsRetreats from "@/components/WorkshopsRetreats";
import ForOrganizations from "@/components/ForOrganizations";
import FAQ from "@/components/FAQ";
import FinalCTA from "@/components/FinalCTA";
import { getHomePageContent } from "@/lib/cms";
import { getRetreatsOverview } from "@/lib/retreats";

export default async function Home() {
  const [homeCms, retreatsOverview] = await Promise.all([
    getHomePageContent(),
    getRetreatsOverview(),
  ]);

  return (
    <main className="flex flex-col w-full">
      <Hero content={homeCms} />
      <TargetAudience />
      <VideoSection src={homeCms.class_video} title={homeCms.class_video_title} />
      <Programs />
      <WhyUs />
      <Founder image={homeCms.founder_image} />
      <ShaktiDifference />
      <HowItWorks />
      <YogaTherapy image={homeCms.therapy_image} />
      <Stories />
      <GoogleReviews
        rating={homeCms.google_rating}
        count={homeCms.google_review_count}
        url={homeCms.google_reviews_url}
      />
      <RecentUpdates />
      <AppDownload appStoreUrl={homeCms.app_store_url} playStoreUrl={homeCms.play_store_url} />
      <WorkshopsRetreats
        workshopImage={homeCms.workshop_image}
        retreatImage={homeCms.retreat_image}
        retreatSummary={retreatsOverview.homepage}
      />
      <ForOrganizations />
      <FAQ />
      <FinalCTA />
    </main>
  );
}
