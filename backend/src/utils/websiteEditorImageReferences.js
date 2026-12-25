import WebsiteBannerSettings from "../models/WebsiteBannerSettings.js";
import WebsiteCategoryHighlightSettings from "../models/WebsiteCategoryHighlightSettings.js";
import WebsiteCertificateSectionSettings from "../models/WebsiteCertificateSectionSettings.js";
import WebsiteStudyResourceSettings from "../models/WebsiteStudyResourceSettings.js";
import WebsitePartnerSettings from "../models/WebsitePartnerSettings.js";
import WebsitePlacementSettings from "../models/WebsitePlacementSettings.js";
import WebsiteTeamSettings from "../models/WebsiteTeamSettings.js";
import WebsiteTestimonialSettings from "../models/WebsiteTestimonialSettings.js";
import WebsiteAboutSectionSettings from "../models/WebsiteAboutSectionSettings.js";

const imageReferenceQueries = [
  [WebsiteBannerSettings, "slides.imageVersion"],
  [WebsiteCategoryHighlightSettings, "items.iconVersion"],
  [WebsiteCertificateSectionSettings, "imageVersion"],
  [WebsiteStudyResourceSettings, "items.imageVersion"],
  [WebsitePartnerSettings, "logos.imageVersion"],
  [WebsitePlacementSettings, "stories.imageVersion"],
  [WebsiteTeamSettings, "members.imageVersion"],
  [WebsiteTestimonialSettings, "testimonials.imageVersion"],
  [WebsiteAboutSectionSettings, "primaryImageVersion"],
  [WebsiteAboutSectionSettings, "secondaryImageVersion"],
];

export const isWebsiteEditorImageReferenced = async (instituteId, version) => {
  const references = await Promise.all(
    imageReferenceQueries.map(([SettingsModel, path]) =>
      SettingsModel.exists({ instituteId, [path]: version })
    )
  );

  return references.some(Boolean);
};
