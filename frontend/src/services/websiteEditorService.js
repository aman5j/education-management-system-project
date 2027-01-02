
import api from "./api";

const websiteEditorService = {
  // Header Services
  async getHeaderSettings() {
    const response = await api.get("/website-editor/header", {
      silent: true,
    });
    return response.data?.data?.settings || {};
  },

  async updateHeaderSettings(payload) {
    const response = await api.put("/website-editor/header", payload, {
      silent: true,
    });
    return response.data?.data?.settings || {};
  },

  // Menu Services
  async getMenuSettings() {
    const response = await api.get("/website-editor/menu", {
      silent: true,
    });
    return response.data?.data?.settings || {};
  },

  async updateMenuSettings(payload) {
    const response = await api.put("/website-editor/menu", payload, {
      silent: true,
    });
    return response.data?.data?.settings || {};
  },

  // Banner Services
  async getBannerSettings() {
    const response = await api.get("/website-editor/banner", {
      silent: true,
    });
    return response.data?.data?.settings || { slides: [] };
  },

  async uploadBannerSlide(file, slideKey = "") {
    const formData = new FormData();
    formData.append("image", file);

    if (slideKey) formData.append("slideKey", slideKey);

    const response = await api.post(
      "/website-editor/banner/slides",
      formData,
      {
        headers: { "Content-Type": undefined },
        silent: true,
      }
    );

    return response.data?.data?.settings || { slides: [] };
  },

  async deleteBannerSlide(slideKey) {
    const response = await api.delete(
      `/website-editor/banner/slides/${encodeURIComponent(slideKey)}`,
      { silent: true }
    );
    return response.data?.data?.settings || { slides: [] };
  },

  async reorderBannerSlides(slideKeys) {
    const response = await api.put(
      "/website-editor/banner/reorder",
      { slideKeys },
      { silent: true }
    );
    return response.data?.data?.settings || { slides: [] };
  },


  // Public Website Header
  async getPublicHeaderSettings() {
    const response = await api.get(
      "/website-editor/public/header",
      { silent: true }
    );

    return response.data?.data?.settings || {};
  },

  // Public Website Menu
  async getPublicMenuSettings() {
    const response = await api.get(
      "/website-editor/public/menu",
      { silent: true }
    );

    return response.data?.data?.settings || {
      items: [],
    };
  },

  // Public Website Banner
  async getPublicBannerSettings() {
    const response = await api.get(
      "/website-editor/public/banner",
      { silent: true }
    );

    return response.data?.data?.settings || {
      slides: [],
    };
  },

  // Category Highlights Services
  async getCategoryHighlights() {
    const response = await api.get(
      "/website-editor/category-highlights",
      { silent: true }
    );
    return response.data?.data?.settings || { items: [] };
  },

  async updateCategoryHighlights(payload) {
    const response = await api.put(
      "/website-editor/category-highlights",
      payload,
      { silent: true }
    );
    return response.data?.data?.settings || { items: [] };
  },

  async uploadCategoryHighlightIcon(file) {
    const formData = new FormData();
    formData.append("image", file);

    const response = await api.post(
      "/website-editor/category-highlights/icons",
      formData,
      {
        headers: { "Content-Type": undefined },
        silent: true,
      }
    );

    return response.data?.data || {};
  },

  // Phase 6: Course Categories
  async getCourseCategorySettings() {
    const response = await api.get(
      "/website-editor/course-categories",
      { silent: true }
    );

    return response.data?.data || {
      settings: { selectedCategoryIds: [] },
      categories: [],
    };
  },

  async updateCourseCategorySettings(payload) {
    const response = await api.put(
      "/website-editor/course-categories",
      payload,
      { silent: true }
    );

    return response.data?.data?.settings || {
      selectedCategoryIds: [],
    };
  },

  async getPublicCourseCategories() {
    const response = await api.get(
      "/website-editor/public/course-categories",
      { silent: true }
    );

    return response.data?.data?.categories || [];
  },

  // Phase 7: Trending Courses
  async getTrendingCourseSettings() {
    const response = await api.get(
      "/website-editor/trending-courses",
      { silent: true }
    );

    return response.data?.data || {
      settings: { selectedCourseIds: [] },
      courses: [],
    };
  },

  async updateTrendingCourseSettings(payload) {
    const response = await api.put(
      "/website-editor/trending-courses",
      payload,
      { silent: true }
    );

    return response.data?.data?.settings || {
      selectedCourseIds: [],
    };
  },

  async getPublicTrendingCourses() {
    const response = await api.get(
      "/website-editor/public/trending-courses",
      { silent: true }
    );

    return response.data?.data?.courses || [];
  },


  // Public All Courses catalogue
async getPublicCourses(params = {}) {
  const response = await api.get(
    "/website-editor/public/courses",
    {
      params,
      silent: true,
    }
  );

  return response.data?.data || {
    courses: [],
    pagination: {
      page: 1,
      limit: 9,
      total: 0,
      totalPages: 0,
    },
  };
},

// Public course details by ID.
// Supports all Published courses, not only Trending Courses.
async getPublicCourseById(courseId) {
  const response = await api.get(
    `/website-editor/public/courses/${courseId}`,
    { silent: true }
  );

  return response.data?.data?.course || null;
},

  // Phase 8: Study Resources
  async getStudyResourcesSettings() {
    const response = await api.get(
      "/website-editor/study-resources",
      { silent: true }
    );

    return response.data?.data?.settings || { items: [] };
  },

  async updateStudyResourcesSettings(payload) {
    const response = await api.put(
      "/website-editor/study-resources",
      payload,
      { silent: true }
    );

    return response.data?.data?.settings || { items: [] };
  },

  async uploadStudyResourceImage(file) {
    const formData = new FormData();
    formData.append("image", file);

    const response = await api.post(
      "/website-editor/study-resources/images",
      formData,
      {
        headers: { "Content-Type": undefined },
        silent: true,
      }
    );

    return response.data?.data || {};
  },

  async getPublicStudyResources() {
    const response = await api.get(
      "/website-editor/public/study-resources",
      { silent: true }
    );

    return response.data?.data?.items || [];
  },

  
  // Phase 9: Certificate Section
  async getCertificateSectionSettings() {
    const response = await api.get(
      "/website-editor/certificate-section",
      { silent: true }
    );

    return response.data?.data?.settings || {
      enabled: false,
      imageUrl: "",
      imageVersion: "",
      title: "",
      highlightText: "",
      description: "",
      listItems: [],
      buttonText: "View Full Certificate",
      buttonAction: "image",
      externalUrl: "",
    };
  },

  async updateCertificateSectionSettings(payload) {
    const response = await api.put(
      "/website-editor/certificate-section",
      payload,
      { silent: true }
    );

    return response.data?.data?.settings || payload;
  },

  async uploadCertificateSectionImage(file) {
    const formData = new FormData();
    formData.append("image", file);

    const response = await api.post(
      "/website-editor/certificate-section/image",
      formData,
      {
        headers: { "Content-Type": undefined },
        silent: true,
      }
    );

    return response.data?.data || {};
  },

  async getPublicCertificateSection() {
    const response = await api.get(
      "/website-editor/public/certificate-section",
      { silent: true }
    );

    return response.data?.data?.settings || null;
  },



  // Phase 10: Partners
  async getPartnerSettings() {
    const response = await api.get(
      "/website-editor/partners",
      { silent: true }
    );

    return response.data?.data?.settings || {
      enabled: true,
      heading:
        "Trusted by industry leaders and valued partners worldwide",
      highlightText: "industry leaders and valued partners",
      visibleCount: 5,
      autoSlide: true,
      logos: [],
    };
  },

  async updatePartnerSettings(payload) {
    const response = await api.put(
      "/website-editor/partners",
      payload,
      { silent: true }
    );

    return response.data?.data?.settings || payload;
  },

  async uploadPartnerLogo(file) {
    const formData = new FormData();
    formData.append("image", file);

    const response = await api.post(
      "/website-editor/partners/logos",
      formData,
      {
        headers: { "Content-Type": undefined },
        silent: true,
      }
    );

    return response.data?.data || {};
  },

  async getPublicPartnerSettings() {
    const response = await api.get(
      "/website-editor/public/partners",
      { silent: true }
    );

    return response.data?.data?.settings || null;
  },




  // Phase 11: Placement Stories
  async getPlacementStoriesSettings() {
    const response = await api.get(
      "/website-editor/placement-stories",
      { silent: true }
    );

    return response.data?.data?.settings || {
      enabled: true,
      heading: "Our Success Placement Story",
      highlightText: "Placement Story",
      stories: [],
    };
  },

  async updatePlacementStoriesSettings(payload) {
    const response = await api.put(
      "/website-editor/placement-stories",
      payload,
      { silent: true }
    );

    return response.data?.data?.settings || payload;
  },

  async uploadPlacementStoryImage(file) {
    const formData = new FormData();
    formData.append("image", file);

    const response = await api.post(
      "/website-editor/placement-stories/images",
      formData,
      {
        headers: { "Content-Type": undefined },
        silent: true,
      }
    );

    return response.data?.data || {};
  },

  async getPublicPlacementStories() {
    const response = await api.get(
      "/website-editor/public/placement-stories",
      { silent: true }
    );

    return response.data?.data?.settings || null;
  },



  // Phase 12: Our Team
  async getTeamSettings() {
    const response = await api.get(
      "/website-editor/our-team",
      { silent: true }
    );

    return response.data?.data?.settings || {
      enabled: true,
      heading: "Our Team",
      highlightText: "Team",
      description: "",
      members: [],
    };
  },

  async updateTeamSettings(payload) {
    const response = await api.put(
      "/website-editor/our-team",
      payload,
      { silent: true }
    );

    return response.data?.data?.settings || payload;
  },

  async uploadTeamMemberImage(file) {
    const formData = new FormData();
    formData.append("image", file);

    const response = await api.post(
      "/website-editor/our-team/images",
      formData,
      {
        headers: { "Content-Type": undefined },
        silent: true,
      }
    );

    return response.data?.data || {};
  },

  async getPublicTeamSettings() {
    const response = await api.get(
      "/website-editor/public/our-team",
      { silent: true }
    );

    return response.data?.data?.settings || null;
  },



  // Phase 13: Free Videos
  async getFreeVideoSettings() {
    const response = await api.get(
      "/website-editor/free-videos",
      { silent: true }
    );

    return response.data?.data?.settings || {
      enabled: true,
      heading: "Free Videos",
      highlightText: "Videos",
      description:
        "Watch our most popular and high-quality free videos to boost your learning journey.",
      videos: [],
    };
  },

  async updateFreeVideoSettings(payload) {
    const response = await api.put(
      "/website-editor/free-videos",
      payload,
      { silent: true }
    );

    return response.data?.data?.settings || payload;
  },

  async getPublicFreeVideos() {
    const response = await api.get(
      "/website-editor/public/free-videos",
      { silent: true }
    );

    return response.data?.data?.settings || null;
  },



  // Phase 14: Careers
  async getCareerSettings() {
    const response = await api.get(
      "/website-editor/careers",
      { silent: true }
    );

    return response.data?.data?.settings || {
      enabled: true,
      heading: "Join Our Growing Team",
      highlightText: "Team",
      description:
        "Explore exciting career opportunities and be part of the team that's revolutionizing education technology.",
      jobs: [],
    };
  },

  async updateCareerSettings(payload) {
    const response = await api.put(
      "/website-editor/careers",
      payload,
      { silent: true }
    );

    return response.data?.data?.settings || payload;
  },

  async getPublicCareerSettings() {
    const response = await api.get(
      "/website-editor/public/careers",
      { silent: true }
    );

    return response.data?.data?.settings || null;
  },



  // Phase 15: Testimonials
  async getTestimonialSettings() {
    const response = await api.get(
      "/website-editor/testimonials",
      { silent: true }
    );

    return response.data?.data?.settings || {
      enabled: true,
      sectionLabel: "Testimonials",
      heading: "What Our Students Say",
      highlightText: "Students Say",
      description:
        "Hear from our students about their learning experience and journey with us.",
      testimonials: [],
    };
  },

  async updateTestimonialSettings(payload) {
    const response = await api.put(
      "/website-editor/testimonials",
      payload,
      { silent: true }
    );

    return response.data?.data?.settings || payload;
  },

  async uploadTestimonialImage(file) {
    const formData = new FormData();
    formData.append("image", file);

    const response = await api.post(
      "/website-editor/testimonials/images",
      formData,
      {
        headers: { "Content-Type": undefined },
        silent: true,
      }
    );

    return response.data?.data || {};
  },

  async getPublicTestimonialSettings() {
    const response = await api.get(
      "/website-editor/public/testimonials",
      { silent: true }
    );

    return response.data?.data?.settings || null;
  },


    // Phase 17: Footer
  async getFooterSettings() {
    const response = await api.get(
      "/website-editor/footer",
      { silent: true }
    );

    return response.data?.data?.settings || {
      instituteDescription: "",
      columnOneHeading: "Useful Links",
      columnOneLinks: [],
      columnTwoHeading: "Our Company",
      columnTwoLinks: [],
      columnThreeHeading: "Get in Touch",
    };
  },

  async updateFooterSettings(payload) {
    const response = await api.put(
      "/website-editor/footer",
      payload,
      { silent: true }
    );

    return response.data?.data?.settings || payload;
  },


  // Website Policies
  async getWebsitePolicies() {
    const response = await api.get("/website-editor/policies", {
      silent: true,
    });

    return response.data?.data || { policies: [] };
  },

  async saveWebsitePolicyDraft(policyType, payload) {
    const response = await api.put(
      `/website-editor/policies/${encodeURIComponent(policyType)}/draft`,
      payload,
      { silent: true }
    );

    return response.data?.data || {};
  },

  async publishWebsitePolicy(policyType) {
    const response = await api.post(
      `/website-editor/policies/${encodeURIComponent(policyType)}/publish`,
      {},
      { silent: true }
    );

    return response.data?.data || {};
  },

  async getPublicWebsitePolicy(policyType) {
    const response = await api.get(
      `/website-editor/public/policies/${encodeURIComponent(policyType)}`,
      { silent: true }
    );

    return response.data?.data?.policy || null;
  },


  async getPublicFooterSettings() {
    const response = await api.get(
      "/website-editor/public/footer",
      { silent: true }
    );

    return response.data?.data || {
      settings: {},
      institute: {},
    };
  },



  // Phase 24: About Section
  async getAboutSectionSettings() {
    const response = await api.get(
      "/website-editor/about-section",
      { silent: true }
    );

    return response.data?.data?.settings || null;
  },

  async updateAboutSectionSettings(payload) {
    const response = await api.put(
      "/website-editor/about-section",
      payload,
      { silent: true }
    );

    return response.data?.data?.settings || payload;
  },

  async uploadAboutSectionImage(imageKey, file) {
    if (!["primary", "secondary"].includes(imageKey)) {
      throw new Error("Invalid About Section image type.");
    }

    const formData = new FormData();
    formData.append("image", file);

    const response = await api.post(
      `/website-editor/about-section/images/${imageKey}`,
      formData,
      {
        headers: { "Content-Type": undefined },
        silent: true,
      }
    );

    return response.data?.data || {};
  },

  async getPublicAboutSectionSettings() {
    const response = await api.get(
      "/website-editor/public/about-section",
      { silent: true }
    );

    return response.data?.data?.settings || null;
  },




  // Website Payment Details

  async getWebsitePaymentDetails() {
    const response = await api.get(
      "/website-editor/payment-details",
      { silent: true }
    );

    return response.data?.data?.paymentDetails || [];
  },

  async createWebsitePaymentDetail(payload) {
    const response = await api.post(
      "/website-editor/payment-details",
      payload,
      {
        headers: { "Content-Type": undefined },
        silent: true,
      }
    );

    return response.data?.data?.paymentDetail || null;
  },

  async updateWebsitePaymentDetail(id, payload) {
    const response = await api.put(
      `/website-editor/payment-details/${encodeURIComponent(id)}`,
      payload,
      {
        headers: { "Content-Type": undefined },
        silent: true,
      }
    );

    return response.data?.data?.paymentDetail || null;
  },

  async deleteWebsitePaymentDetail(id) {
    const response = await api.delete(
      `/website-editor/payment-details/${encodeURIComponent(id)}`,
      { silent: true }
    );

    return response.data;
  },

  async getPublicWebsitePaymentDetails() {
    const response = await api.get(
      "/website-editor/public/payment-details",
      { silent: true }
    );

    return response.data?.data?.paymentDetails || [];
  },

  // Public Academic Calendar
  async getPublicWebsiteAcademicCalendar() {
    const response = await api.get(
      "/website-editor/public/academic-calendar",
      { silent: true }
    );

    return (
      response.data?.data?.academicCalendar || {
        available: false,
        fileName: "",
        fileSizeBytes: 0,
        updatedAt: null,
        downloadUrl: "",
      }
    );
  },

  // Fetch payment QR image using the existing EMS Axios
  // authentication and institute session handling.
  async getPaymentQrImage(imageUrl) {
    if (!imageUrl || typeof imageUrl !== "string") {
      throw new Error("Invalid QR image URL.");
    }

    let pathname;

    try {
      pathname = new URL(
        imageUrl,
        "http://localhost"
      ).pathname;
    } catch {
      throw new Error("Invalid QR image URL.");
    }

    // Remove the API prefix because the existing Axios
    // instance already applies its configured /api base URL.
    pathname = pathname.replace(/^\/api(?=\/|$)/i, "");

    // Only allow the existing payment QR endpoints.
    if (
      !/^\/website-editor\/(?:public\/)?payment-details\/[a-f\d]{24}\/qr-code$/i.test(
        pathname
      )
    ) {
      throw new Error("Invalid payment QR endpoint.");
    }

    const response = await api.get(pathname, {
      responseType: "blob",
      silent: true,
    });

    const blob = response.data;

    const contentType =
      blob?.type ||
      response.headers?.["content-type"] ||
      "";

    if (!blob || !blob.size || !contentType.startsWith("image/")) {
      throw new Error("Invalid QR image response.");
    }

    // Preserve the image MIME type if the browser Blob
    // does not expose it correctly.
    return blob.type
      ? blob
      : new Blob([blob], { type: contentType });
  },



  // Academic Calendar Management

  async getWebsiteAcademicCalendar() {
    const response = await api.get(
      "/website-editor/academic-calendar",
      { silent: true }
    );

    return (
      response.data?.data?.academicCalendar || {
        available: false,
        fileName: "",
        fileSizeBytes: 0,
        updatedAt: null,
      }
    );
  },

  async uploadWebsiteAcademicCalendar(file) {
    const formData = new FormData();

    formData.append("pdf", file);

    const response = await api.put(
      "/website-editor/academic-calendar/pdf",
      formData,
      {
        headers: { "Content-Type": undefined },
        silent: true,
      }
    );

    return response.data?.data?.academicCalendar || null;
  },

  async getWebsiteAcademicCalendarPdf() {
    const response = await api.get(
      "/website-editor/academic-calendar/pdf",
      {
        responseType: "blob",
        silent: true,
      }
    );

    return response.data;
  },

  async deleteWebsiteAcademicCalendar() {
    const response = await api.delete(
      "/website-editor/academic-calendar",
      { silent: true }
    );

    return response.data;
  },


};

export default websiteEditorService;
