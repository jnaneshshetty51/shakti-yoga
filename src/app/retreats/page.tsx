import RetreatsClient from "./RetreatsClient";
import { CMS_DEFAULTS, getCmsValues } from "@/lib/cms";
import { getRetreatsOverview } from "@/lib/retreats";

// Read the same current editorial photos and retreat cohorts on each request.
export const dynamic = "force-dynamic";

export default async function RetreatsPage(props: {
    searchParams: Promise<{ interest?: string }>;
}) {
    const [{ workshop_image, retreat_image }, overview, params] = await Promise.all([
        getCmsValues("home", {
            workshop_image: CMS_DEFAULTS.home_workshop_image,
            retreat_image: CMS_DEFAULTS.home_retreat_image,
        }),
        getRetreatsOverview(),
        props.searchParams,
    ]);

    return (
        <RetreatsClient
            workshopImage={workshop_image}
            retreatImage={retreat_image}
            overview={overview}
            initialInterest={params?.interest}
        />
    );
}
