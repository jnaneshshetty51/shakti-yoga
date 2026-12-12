import RetreatsClient from "./RetreatsClient";
import { CMS_DEFAULTS, getCmsValues } from "@/lib/cms";

// Read the same current editorial photos as the homepage on each request.
export const dynamic = "force-dynamic";

export default async function RetreatsPage() {
    const { workshop_image, retreat_image } = await getCmsValues("home", {
        workshop_image: CMS_DEFAULTS.home_workshop_image,
        retreat_image: CMS_DEFAULTS.home_retreat_image,
    });

    return <RetreatsClient workshopImage={workshop_image} retreatImage={retreat_image} />;
}
