import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  FiFileText,
  FiArrowLeft,
  FiGlobe,
  FiChevronLeft,
  FiChevronRight,
  FiLayout,
  FiMenu,
  FiImage,
  FiGrid,
  FiBookOpen,
  FiAward,
  FiUsers,
  FiBriefcase,
  FiVideo,
  FiMessageSquare,
  FiPhone,
  FiLayers,
  FiSettings,
  FiSave,
  FiX,
  FiLock,
  FiRefreshCw,
  FiExternalLink,
  FiSearch,
  FiSmartphone,
  FiCalendar,
} from "react-icons/fi";

import websiteEditorService from "../../../services/websiteEditorService";
import instituteSettingsService from "../../../services/instituteSettingsService";
import contactUsService from "../../../services/contactUsService";
import AboutSectionControls from "./components/AboutSectionControls";

import SiteSettingsControls from "./components/SiteSettingsControls";
import WebsitePoliciesControls from "./components/WebsitePoliciesControls";
import PaymentDetailsManagement from "./payment-details/PaymentDetailsManagement";
import AcademicCalendarControls from "./components/AcademicCalendarControls";
import MenuControls from "./components/MenuControls";
import BannerControls from "./components/BannerControls";
import CategoryHighlightsControls from "./components/CategoryHighlightsControls";
import CourseCategoriesControls from "./components/CourseCategoriesControls";
import TrendingCoursesControls from "./components/TrendingCoursesControls";
import StudyResourcesControls from "./components/StudyResourcesControls";
import CertificateSectionControls from "./components/CertificateSectionControls";
import PartnersControls from "./components/PartnersControls";
import PlacementStoriesControls from "./components/PlacementStoriesControls";
import OurTeamControls from "./components/OurTeamControls";
import FreeVideosControls from "./components/FreeVideosControls";
import CareersControls from "./components/CareersControls";
import TestimonialsControls from "./components/TestimonialsControls";
import ContactUsControls from "./components/ContactUsControls";
import FooterControls from "./components/FooterControls";
import HeaderControls from "./components/HeaderControls";
import WebsitePreview from "./components/WebsitePreview";

import "./StudyResources.phase8.css";
import "./CertificateSection.phase9.css";
import "./Partners.phase10.css";
import "./PlacementStories.phase11.css";
import "./OurTeam.phase12.css";
import "./FreeVideos.phase13.css";
import "./Careers.phase14.css";
import "./Testimonials.phase15.css";
import "./ContactUs.phase16.css";
import "./Footer.phase17.css";
import "./WebsiteEditor.css";

import { getAssetUrl } from "../../../utils/assetUrl";
import notification, {
  getApiErrorMessage,
} from "../../../utils/notification";

/* ------------------------------------------------------------------ */
/* Initial states                                                      */
/* ------------------------------------------------------------------ */

const initialHeader = {
  topbarEnabled: true,
  announcementText: "",
  showTopbarEmail: true,
  showTopbarPhone: true,
  quickLinks: [],
  socialLinks: [],
  showInstituteLogo: true,
  showInstituteName: true,

  showLoginButton: true,
  loginButtonLabel: "Login/Register",
  loginButtonUrl: "/login",

  showEnquiryButton: true,
  enquiryButtonLabel: "Book Free Demo",
  enquiryButtonUrl: "/contact",
};

const initialInstitute = {
  instituteName: "",
  logoUrl: "",
  email: "",
  phone: "",
  alternatePhone: "",
  website: "",
  address: "",
};

const initialMenu = { items: [] };
const initialBanner = { slides: [] };
const initialCategoryHighlights = { items: [] };
const initialAboutSection = {
  isVisible: true,
  eyebrow: "ABOUT US",
  title: "",
  description: "",
  tabs: [
    { key: "mission", label: "Mission", contentHtml: "" },
    { key: "vision", label: "Vision", contentHtml: "" },
    { key: "core-values", label: "Core Values", contentHtml: "" },
  ],
  primaryImageUrl: "",
  primaryImageVersion: "",
  secondaryImageUrl: "",
  secondaryImageVersion: "",
  secondaryImageDescription: "",
  experienceValue: 0,
  experienceSuffix: "+",
  experienceLabel: "Years of Experience",
};
const initialCourseCategories = { selectedCategoryIds: [] };
const initialTrendingCourses = { selectedCourseIds: [] };
const initialStudyResources = { items: [] };

const initialCertificateSection = {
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

const initialPartners = {
  enabled: true,
  heading: "Trusted by industry leaders and valued partners worldwide",
  highlightText: "industry leaders and valued partners",
  visibleCount: 5,
  autoSlide: true,
  logos: [],
};

const initialPlacementStories = {
  enabled: true,
  heading: "Our Success Placement Story",
  highlightText: "Placement Story",
  stories: [],
};

const initialTeam = {
  enabled: true,
  heading: "Our Team",
  highlightText: "Team",
  description:
    "We craft solutions that amplify key characteristics, achieving a harmonious balance of function and intent. Through careful analysis and collaborative engagement, our spaces transcend the conventional.",
  members: [],
};

const initialFreeVideos = {
  enabled: true,
  heading: "Free Videos",
  highlightText: "Videos",
  description:
    "Watch our most popular and high-quality free videos to boost your learning journey.",
  videos: [],
};

const initialCareers = {
  enabled: true,
  heading: "Join Our Growing Team",
  highlightText: "Team",
  description:
    "Explore exciting career opportunities and be part of the team that's revolutionizing education technology.",
  jobs: [],
};

const initialTestimonials = {
  enabled: true,
  sectionLabel: "Testimonials",
  heading: "What Our Students Say",
  highlightText: "Students Say",
  description:
    "Hear from our students about their learning experience and journey with us.",
  testimonials: [],
};

const initialContactUs = {
  enabled: true,
  heading: "Get in Touch",
  description:
    "Have a question about a batch, test series or books? Send us a message and our team will help you choose the right preparation path.",
};

const initialFooterSettings = {
  instituteDescription:
    "Empowering learners with industry-relevant courses, practical training and career support to build a successful future.",
  columnOneHeading: "Useful Links",
  columnOneLinks: [],
  columnTwoHeading: "Our Company",
  columnTwoLinks: [],
  columnThreeHeading: "Get in Touch",
};

/* Sections are grouped so the sidebar is easier to scan. */
const editorSections = [
  { id: "header", label: "Header", phase: 2, icon: FiLayout, group: "Top of page", desc: "Logo, contact details and top bar" },
  { id: "menu", label: "Menu", phase: 3, icon: FiMenu, group: "Top of page", desc: "Navigation links and dropdown items" },
  { id: "banner", label: "Banner", phase: 4, icon: FiImage, group: "Top of page", desc: "Homepage slider images" },

  { id: "categories", label: "Category Highlights", phase: 5, icon: FiGrid, group: "Courses", desc: "Highlight cards shown under the banner" },
  {
    id: "about",
    label: "About Section",
    phase: 24,
    icon: FiUsers,
    group: "Courses",
    desc: "Manage your institute About Section and three tabs",
  },
  { id: "coursescategory", label: "Course Categories", phase: 6, icon: FiImage, group: "Courses", desc: "Choose which course categories appear" },
  { id: "courses", label: "Trending Courses", phase: 7, icon: FiBookOpen, group: "Courses", desc: "Pick the courses shown as trending" },
  { id: "resources", label: "Study Resources", phase: 8, icon: FiLayers, group: "Courses", desc: "Study material cards with buttons" },

  { id: "certificate", label: "Certificate Section", phase: 9, icon: FiAward, group: "Trust & Proof", desc: "Certificate image, text and button" },
  { id: "partners", label: "Partners", phase: 10, icon: FiBriefcase, group: "Trust & Proof", desc: "Partner logos and slider options" },
  { id: "placements", label: "Placement Stories", phase: 11, icon: FiUsers, group: "Trust & Proof", desc: "Student success stories" },
  { id: "testimonials", label: "Testimonials", phase: 15, icon: FiMessageSquare, group: "Trust & Proof", desc: "What your students say about you" },

  { id: "team", label: "Our Team", phase: 12, icon: FiUsers, group: "Community", desc: "Team members and their designations" },
  { id: "videos", label: "Free Videos", phase: 13, icon: FiVideo, group: "Community", desc: "Free YouTube videos for visitors" },
  { id: "careers", label: "Careers", phase: 14, icon: FiBriefcase, group: "Community", desc: "Open job positions" },

  { id: "contact", label: "Contact Us", phase: 16, icon: FiPhone, group: "Bottom of page", desc: "Contact form heading and short text" },
  { id: "footer", label: "Footer", phase: 17, icon: FiLayers, group: "Bottom of page", desc: "Footer text, links and social icons" },

  { id: "pages", label: "Pages Management", phase: 18, icon: FiGlobe, group: "Advanced", desc: "Create and manage website pages" },
  {
    id: "policies",
    label: "Policies",
    phase: 21,
    icon: FiFileText,
    group: "Advanced",
    desc: "Manage Privacy Policy, Terms & Conditions and Refund Policy",
  },
  {
    id: "payment-details",
    label: "Payment Details",
    phase: 25,
    icon: FiSmartphone,
    group: "Advanced",
    desc: "Manage bank accounts, UPI IDs and QR payment details",
  },
  {
    id: "academic-calendar",
    label: "Academic Calendar",
    phase: 26,
    icon: FiCalendar,
    group: "Advanced",
    desc: "Upload, preview, replace and delete your academic calendar PDF",
  },
  { id: "media", label: "Media Library", phase: 19, icon: FiImage, group: "Advanced", desc: "All uploaded images in one place" },
  {
    id: "site-settings",
    label: "Site Settings",
    phase: 23,
    icon: FiGlobe,
    group: "Advanced",
    desc: "Manage website title, description and favicon",
  },
  { id: "seo", label: "SEO Settings", phase: 20, icon: FiSettings, group: "Advanced", desc: "Page titles and search engine settings" },
];

const sameData = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const withOrder = (list) =>
  (Array.isArray(list) ? list : []).map((item, index) => ({
    ...item,
    displayOrder: index,
  }));

const withOrderAndVisibility = (list) =>
  (Array.isArray(list) ? list : []).map((item, index) => ({
    ...item,
    displayOrder: index,
    isVisible: item.isVisible !== false,
  }));

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

const WebsiteEditor = () => {
  const navigate = useNavigate();

  const [activeSection, setActiveSection] = useState("header");
  const [expandedSection, setExpandedSection] = useState("header");
  const [panelOpen, setPanelOpen] = useState(false);
  const stageRef = useRef(null);
  const [previewDevice, setPreviewDevice] = useState("desktop");
  const [sectionQuery, setSectionQuery] = useState("");

  const [header, setHeader] = useState(initialHeader);
  const [savedHeader, setSavedHeader] = useState(initialHeader);

  const [institute, setInstitute] = useState(initialInstitute);
  const [savedInstitute, setSavedInstitute] = useState(initialInstitute);

  const [menu, setMenu] = useState(initialMenu);
  const [savedMenu, setSavedMenu] = useState(initialMenu);

  const [banner, setBanner] = useState(initialBanner);
  const [uploadingBanner, setUploadingBanner] = useState(false);

  const [categoryHighlights, setCategoryHighlights] = useState(
    initialCategoryHighlights
  );
  const [savedCategoryHighlights, setSavedCategoryHighlights] = useState(
    initialCategoryHighlights
  );

  const [aboutSection, setAboutSection] = useState(initialAboutSection);
  const [savedAboutSection, setSavedAboutSection] = useState(initialAboutSection);

  const [availableCourseCategories, setAvailableCourseCategories] =
    useState([]);
  const [courseCategories, setCourseCategories] = useState(
    initialCourseCategories
  );
  const [savedCourseCategories, setSavedCourseCategories] = useState(
    initialCourseCategories
  );

  const [availableTrendingCourses, setAvailableTrendingCourses] =
    useState([]);
  const [trendingCourses, setTrendingCourses] = useState(
    initialTrendingCourses
  );
  const [savedTrendingCourses, setSavedTrendingCourses] = useState(
    initialTrendingCourses
  );

  const [studyResources, setStudyResources] = useState(initialStudyResources);
  const [savedStudyResources, setSavedStudyResources] = useState(
    initialStudyResources
  );

  const [certificateSection, setCertificateSection] = useState(
    initialCertificateSection
  );
  const [savedCertificateSection, setSavedCertificateSection] = useState(
    initialCertificateSection
  );

  const [partners, setPartners] = useState(initialPartners);
  const [savedPartners, setSavedPartners] = useState(initialPartners);

  const [placementStories, setPlacementStories] = useState(
    initialPlacementStories
  );
  const [savedPlacementStories, setSavedPlacementStories] = useState(
    initialPlacementStories
  );

  const [team, setTeam] = useState(initialTeam);
  const [savedTeam, setSavedTeam] = useState(initialTeam);

  const [freeVideos, setFreeVideos] = useState(initialFreeVideos);
  const [savedFreeVideos, setSavedFreeVideos] = useState(initialFreeVideos);

  const [careers, setCareers] = useState(initialCareers);
  const [savedCareers, setSavedCareers] = useState(initialCareers);

  const [testimonials, setTestimonials] = useState(initialTestimonials);
  const [savedTestimonials, setSavedTestimonials] = useState(
    initialTestimonials
  );

  const [contactUs, setContactUs] = useState(initialContactUs);
  const [savedContactUs, setSavedContactUs] = useState(initialContactUs);

  const [footerSettings, setFooterSettings] = useState(
    initialFooterSettings
  );
  const [savedFooterSettings, setSavedFooterSettings] = useState(
    initialFooterSettings
  );

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [logoInputKey, setLogoInputKey] = useState(0);

  const selectedSection = useMemo(
    () => editorSections.find((item) => item.id === activeSection),
    [activeSection]
  );

  const filteredSections = useMemo(() => {
    const query = sectionQuery.trim().toLowerCase();
    if (!query) return editorSections;
    return editorSections.filter((section) =>
      section.label.toLowerCase().includes(query)
    );
  }, [sectionQuery]);

  const logoUrl = institute.logoUrl ? getAssetUrl(institute.logoUrl) : "";

  const bannerSlides = (banner.slides || []).map((slide) => ({
    ...slide,
    imageUrl: getAssetUrl(slide.imageUrl),
  }));

  const hasUnsavedChanges =
    !sameData(header, savedHeader) ||
    !sameData(institute, savedInstitute) ||
    !sameData(menu, savedMenu) ||
    !sameData(courseCategories, savedCourseCategories) ||
    !sameData(categoryHighlights, savedCategoryHighlights) ||
    !sameData(aboutSection, savedAboutSection) ||
    !sameData(trendingCourses, savedTrendingCourses) ||
    !sameData(studyResources, savedStudyResources) ||
    !sameData(certificateSection, savedCertificateSection) ||
    !sameData(partners, savedPartners) ||
    !sameData(placementStories, savedPlacementStories) ||
    !sameData(team, savedTeam) ||
    !sameData(freeVideos, savedFreeVideos) ||
    !sameData(careers, savedCareers) ||
    !sameData(testimonials, savedTestimonials) ||
    !sameData(contactUs, savedContactUs) ||
    !sameData(footerSettings, savedFooterSettings);

  /* ---------------------------------------------------------------- */
  /* Load                                                              */
  /* ---------------------------------------------------------------- */

  const loadSettings = useCallback(async () => {
    setLoading(true);

    try {
      const [
        headerData,
        instituteData,
        menuData,
        bannerData,
        categoryData,
        courseCategoryData,
        trendingCourseData,
        studyResourceData,
        certificateSectionData,
        partnerData,
        placementStoriesData,
        teamData,
        freeVideoData,
        careerData,
        testimonialData,
        contactData,
        footerData,
        aboutSectionData,
      ] = await Promise.all([
        websiteEditorService.getHeaderSettings(),
        instituteSettingsService.getSettings(),
        websiteEditorService.getMenuSettings(),
        websiteEditorService.getBannerSettings(),
        websiteEditorService.getCategoryHighlights(),
        websiteEditorService.getCourseCategorySettings(),
        websiteEditorService.getTrendingCourseSettings(),
        websiteEditorService.getStudyResourcesSettings(),
        websiteEditorService.getCertificateSectionSettings(),
        websiteEditorService.getPartnerSettings(),
        websiteEditorService.getPlacementStoriesSettings(),
        websiteEditorService.getTeamSettings(),
        websiteEditorService.getFreeVideoSettings(),
        websiteEditorService.getCareerSettings(),
        websiteEditorService.getTestimonialSettings(),
        contactUsService.getContactSettings(),
        websiteEditorService.getFooterSettings(),
        websiteEditorService.getAboutSectionSettings(),
      ]);

      const nextHeader = { ...initialHeader, ...(headerData || {}) };
      const nextInstitute = { ...initialInstitute, ...(instituteData || {}) };

      setHeader(nextHeader);
      setSavedHeader(nextHeader);
      setInstitute(nextInstitute);
      setSavedInstitute(nextInstitute);

      const nextMenu = {
        items: Array.isArray(menuData?.items) ? menuData.items : [],
      };
      setMenu(nextMenu);
      setSavedMenu(nextMenu);

      setBanner({
        slides: Array.isArray(bannerData?.slides) ? bannerData.slides : [],
      });

      const nextCategoryHighlights = {
        items: Array.isArray(categoryData?.items) ? categoryData.items : [],
      };
      setCategoryHighlights(nextCategoryHighlights);
      setSavedCategoryHighlights(nextCategoryHighlights);

      // Phase 6: Course categories
      const nextAvailableCategories = Array.isArray(
        courseCategoryData?.categories
      )
        ? courseCategoryData.categories
        : [];

      setAvailableCourseCategories(nextAvailableCategories);

      // Exclude deleted and inactive categories from saved selections.
      const activeCategoryIds = new Set(
        nextAvailableCategories
          .filter((category) => category.status === "Active")
          .map((category) => String(category._id))
      );

      const nextCourseCategories = {
        selectedCategoryIds: Array.isArray(
          courseCategoryData?.settings?.selectedCategoryIds
        )
          ? courseCategoryData.settings.selectedCategoryIds
              .map(String)
              .filter((id) => activeCategoryIds.has(id))
          : [],
      };

      setCourseCategories(nextCourseCategories);
      setSavedCourseCategories(nextCourseCategories);

      // Phase 7: Trending courses
      const nextAvailableTrendingCourses = Array.isArray(
        trendingCourseData?.courses
      )
        ? trendingCourseData.courses
        : [];

      setAvailableTrendingCourses(nextAvailableTrendingCourses);

      const publishedCourseIds = new Set(
        nextAvailableTrendingCourses
          .filter((course) => course.status === "Published")
          .map((course) => String(course._id))
      );

      const nextTrendingCourses = {
        selectedCourseIds: Array.isArray(
          trendingCourseData?.settings?.selectedCourseIds
        )
          ? trendingCourseData.settings.selectedCourseIds
              .map(String)
              .filter((id) => publishedCourseIds.has(id))
          : [],
      };

      setTrendingCourses(nextTrendingCourses);
      setSavedTrendingCourses(nextTrendingCourses);

      // Phase 8: Study resources
      const nextStudyResources = {
        items: withOrder(studyResourceData?.items),
      };
      setStudyResources(nextStudyResources);
      setSavedStudyResources(nextStudyResources);

      // Phase 9: Certificate section
      const nextCertificateSection = {
        ...initialCertificateSection,
        ...(certificateSectionData || {}),
        listItems: withOrder(certificateSectionData?.listItems),
      };
      setCertificateSection(nextCertificateSection);
      setSavedCertificateSection(nextCertificateSection);

      // Phase 10: Partners
      const nextPartners = {
        ...initialPartners,
        ...(partnerData || {}),
        logos: withOrder(partnerData?.logos),
      };
      setPartners(nextPartners);
      setSavedPartners(nextPartners);

      // Phase 11: Placement stories
      const nextPlacementStories = {
        ...initialPlacementStories,
        ...(placementStoriesData || {}),
        stories: withOrderAndVisibility(placementStoriesData?.stories),
      };
      setPlacementStories(nextPlacementStories);
      setSavedPlacementStories(nextPlacementStories);

      // Phase 12: Our team
      const nextTeam = {
        ...initialTeam,
        ...(teamData || {}),
        members: withOrderAndVisibility(teamData?.members),
      };
      setTeam(nextTeam);
      setSavedTeam(nextTeam);

      // Phase 13: Free videos
      const nextFreeVideos = {
        ...initialFreeVideos,
        ...(freeVideoData || {}),
        videos: withOrderAndVisibility(freeVideoData?.videos),
      };
      setFreeVideos(nextFreeVideos);
      setSavedFreeVideos(nextFreeVideos);

      // Phase 14: Careers
      const nextCareers = {
        ...initialCareers,
        ...(careerData || {}),
        jobs: withOrderAndVisibility(careerData?.jobs).map((job) => ({
          ...job,
          skills: Array.isArray(job.skills) ? job.skills : [],
        })),
      };
      setCareers(nextCareers);
      setSavedCareers(nextCareers);

      // Phase 15: Testimonials
      const nextTestimonials = {
        ...initialTestimonials,
        ...(testimonialData || {}),
        testimonials: withOrderAndVisibility(
          testimonialData?.testimonials
        ).map((item) => ({
          ...item,
          imageUrl: item.imageUrl || "",
          imageVersion: item.imageVersion || "",
        })),
      };
      setTestimonials(nextTestimonials);
      setSavedTestimonials(nextTestimonials);

      // Phase 16: Contact us
      const nextContactUs = { ...initialContactUs, ...(contactData || {}) };
      setContactUs(nextContactUs);
      setSavedContactUs(nextContactUs);

      // Phase 17: Footer
      const nextFooterSettings = {
        ...initialFooterSettings,
        ...(footerData || {}),
        columnOneLinks: Array.isArray(footerData?.columnOneLinks)
          ? footerData.columnOneLinks
          : [],
        columnTwoLinks: Array.isArray(footerData?.columnTwoLinks)
          ? footerData.columnTwoLinks
          : [],
      };
      setFooterSettings(nextFooterSettings);
      setSavedFooterSettings(nextFooterSettings);

      const nextAboutSection = {
        ...initialAboutSection,
        ...(aboutSectionData || {}),
        tabs: Array.isArray(aboutSectionData?.tabs)
          ? aboutSectionData.tabs
          : initialAboutSection.tabs,
      };

      setAboutSection(nextAboutSection);
      setSavedAboutSection(nextAboutSection);
    } catch (error) {
      notification.error(
        getApiErrorMessage(error) ||
          "Unable to load website editor settings."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  /* ---------------------------------------------------------------- */
  /* Updaters                                                          */
  /* ---------------------------------------------------------------- */

  const updateHeader = (field, value) => {
    setHeader((current) => ({ ...current, [field]: value }));
  };

  const updateInstitute = (field, value) => {
    setInstitute((current) => ({ ...current, [field]: value }));
  };

  const updateMenu = (items) => setMenu({ items });

  const updateCategoryHighlights = (items) =>
    setCategoryHighlights({ items });

  const uploadCategoryHighlightIcon = async (file) =>
    websiteEditorService.uploadCategoryHighlightIcon(file);

  const uploadAboutSectionImage = async (imageKey, file) => {
    try {
      const uploaded =
        await websiteEditorService.uploadAboutSectionImage(
          imageKey,
          file
        );

      return uploaded;
    } catch (error) {
      notification.error(
        getApiErrorMessage(error) ||
          "Unable to upload About Section image."
      );
      throw error;
    }
  };

  const updateCourseCategories = (selectedCategoryIds) =>
    setCourseCategories({ selectedCategoryIds });

  const updateTrendingCourses = (selectedCourseIds) =>
    setTrendingCourses({ selectedCourseIds });

  const updateStudyResources = (items) =>
    setStudyResources({ items: withOrder(items) });

  const uploadStudyResourceImage = async (file) => {
    try {
      const uploaded =
        await websiteEditorService.uploadStudyResourceImage(file);
      notification.success("Study Resource image uploaded successfully.");
      return uploaded;
    } catch (error) {
      notification.error(
        getApiErrorMessage(error) ||
          "Unable to upload Study Resource image."
      );
      throw error;
    }
  };

  const updateCertificateSection = (nextSettings) =>
    setCertificateSection({
      ...nextSettings,
      listItems: withOrder(nextSettings.listItems),
    });

  const uploadCertificateSectionImage = async (file) => {
    try {
      const uploaded =
        await websiteEditorService.uploadCertificateSectionImage(file);
      notification.success(
        "Certificate Section image uploaded successfully."
      );
      return uploaded;
    } catch (error) {
      notification.error(
        getApiErrorMessage(error) ||
          "Unable to upload Certificate Section image."
      );
      throw error;
    }
  };

  const updatePartners = (nextSettings) =>
    setPartners({
      ...nextSettings,
      logos: withOrder(nextSettings.logos),
    });

  const uploadPartnerLogo = async (file) => {
    try {
      return await websiteEditorService.uploadPartnerLogo(file);
    } catch (error) {
      notification.error(
        getApiErrorMessage(error) || "Unable to upload partner logo."
      );
      throw error;
    }
  };

  const updatePlacementStories = (nextSettings) =>
    setPlacementStories({
      ...nextSettings,
      stories: withOrder(nextSettings.stories),
    });

  const uploadPlacementStoryImage = async (file) => {
    try {
      return await websiteEditorService.uploadPlacementStoryImage(file);
    } catch (error) {
      notification.error(
        getApiErrorMessage(error) ||
          "Unable to upload placement story image."
      );
      throw error;
    }
  };

  const updateTeam = (nextSettings) =>
    setTeam({
      ...nextSettings,
      members: withOrder(nextSettings.members),
    });

  const uploadTeamMemberImage = async (file) => {
    try {
      return await websiteEditorService.uploadTeamMemberImage(file);
    } catch (error) {
      notification.error(
        getApiErrorMessage(error) || "Unable to upload team member image."
      );
      throw error;
    }
  };

  const updateFreeVideos = (nextSettings) =>
    setFreeVideos({
      ...nextSettings,
      videos: withOrder(nextSettings.videos),
    });

  const updateCareers = (nextSettings) =>
    setCareers({
      ...nextSettings,
      jobs: withOrder(nextSettings.jobs),
    });

  const uploadTestimonialImage = async (file) => {
    try {
      return await websiteEditorService.uploadTestimonialImage(file);
    } catch (error) {
      notification.error(
        getApiErrorMessage(error) || "Unable to upload testimonial image."
      );
      throw error;
    }
  };

  const updateTestimonials = (nextSettings) =>
    setTestimonials({
      ...nextSettings,
      testimonials: withOrder(nextSettings.testimonials),
    });

  /* ---------------------------------------------------------------- */
  /* Banner                                                            */
  /* ---------------------------------------------------------------- */

  const handleBannerUpload = async (file, slideKey = "") => {
    if (!file) return;

    setUploadingBanner(true);

    try {
      const updated = await websiteEditorService.uploadBannerSlide(
        file,
        slideKey
      );

      setBanner({
        slides: Array.isArray(updated?.slides) ? updated.slides : [],
      });

      notification.success(
        slideKey
          ? "Banner image replaced successfully."
          : "Banner slide added successfully."
      );
    } catch (error) {
      notification.error(
        getApiErrorMessage(error) || "Unable to upload banner image."
      );
    } finally {
      setUploadingBanner(false);
    }
  };

  const handleBannerDelete = async (slideKey) => {
    const confirmed = await notification.confirm({
      title: "Delete banner slide?",
      text: "This will permanently delete the selected banner image.",
      icon: "warning",
      confirmText: "Delete Slide",
      cancelText: "Cancel",
      confirmButtonColor: "#dc2626",
    });

    if (!confirmed) return;

    try {
      const updated = await websiteEditorService.deleteBannerSlide(slideKey);

      setBanner({
        slides: Array.isArray(updated?.slides) ? updated.slides : [],
      });

      notification.success("Banner slide deleted successfully.");
    } catch (error) {
      notification.error(
        getApiErrorMessage(error) || "Unable to delete banner slide."
      );
    }
  };

  const handleBannerReorder = async (slideKeys) => {
    try {
      const updated = await websiteEditorService.reorderBannerSlides(
        slideKeys
      );

      setBanner({
        slides: Array.isArray(updated?.slides) ? updated.slides : [],
      });

      notification.success("Banner slide order updated.");
    } catch (error) {
      notification.error(
        getApiErrorMessage(error) || "Unable to reorder banner slides."
      );
    }
  };

  /* ---------------------------------------------------------------- */
  /* Sidebar / header helpers                                          */
  /* ---------------------------------------------------------------- */

  /* Texts and images that identify a section inside the preview. */
  const getSectionHints = (sectionId) => {
    const texts = [];
    const images = [];
    const ignoredWords = ["active", "inactive", "published", "draft"];

    const collect = (object) => {
      if (!object) return;

      Object.values(object).forEach((value) => {
        if (typeof value !== "string") return;

        const trimmed = value.trim();
        if (!trimmed) return;

        if (/\.(png|jpe?g|webp|svg|gif)(\?|$)/i.test(trimmed)) {
          images.push(trimmed);
          return;
        }

        if (
          trimmed.length >= 3 &&
          trimmed.length <= 80 &&
          !/^(https?:|\/)/i.test(trimmed) &&
          !/^[a-f0-9]{24}$/i.test(trimmed) &&
          !ignoredWords.includes(trimmed.toLowerCase())
        ) {
          texts.push(trimmed);
        }
      });
    };

    switch (sectionId) {
      case "certificate":
        collect({ title: certificateSection.title });
        collect({ image: certificateSection.imageUrl });
        break;
      case "partners":
        collect({ heading: partners.heading });
        (partners.logos || []).forEach((item) => collect(item));
        break;
      case "placements":
        collect({ heading: placementStories.heading });
        (placementStories.stories || []).forEach((item) => collect(item));
        break;
      case "team":
        collect({ heading: team.heading });
        (team.members || []).forEach((item) => collect(item));
        break;
      case "videos":
        collect({ heading: freeVideos.heading });
        break;
      case "careers":
        collect({ heading: careers.heading });
        break;
      case "testimonials":
        collect({ heading: testimonials.heading });
        break;
      case "contact":
        collect({ heading: contactUs.heading });
        break;
      case "resources":
        (studyResources.items || []).forEach((item) => collect(item));
        break;
      case "categories":
        (categoryHighlights.items || []).forEach((item) => collect(item));
        break;
      case "coursescategory":
        availableCourseCategories
          .filter((item) =>
            courseCategories.selectedCategoryIds.includes(String(item._id))
          )
          .forEach((item) => collect(item));
        break;
      case "courses":
        trendingCourses.selectedCourseIds.forEach((selectedId) =>
          collect(
            availableTrendingCourses.find(
              (item) => String(item._id) === String(selectedId)
            )
          )
        );
        break;
      default:
        break;
    }

    return { texts, images };
  };

  /* Scrolls the live preview so the chosen section is at the top. */
  const scrollPreviewToSection = (sectionId) => {
    const stage = stageRef.current;
    if (!stage) return;

    const normalize = (value) =>
      String(value || "").replace(/\s+/g, " ").trim().toLowerCase();

    const goTo = (element) => {
      const target = element.closest("section") || element;
      const gap = target === element ? 80 : 16;

      // Stage scrolls on desktop; on small screens the page itself scrolls.
      if (stage.scrollHeight <= stage.clientHeight + 1) {
        target.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }

      const top =
        target.getBoundingClientRect().top -
        stage.getBoundingClientRect().top +
        stage.scrollTop -
        gap;

      stage.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    };

    // 1) Explicit marker: <section data-section="partners">
    const marked = stage.querySelector(`[data-section="${sectionId}"]`);
    if (marked) {
      goTo(marked);
      return;
    }

    // 2) Top and bottom sections
    if (["header", "menu", "banner"].includes(sectionId)) {
      stage.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    if (sectionId === "footer") {
      const footerElement = stage.querySelector("footer");
      if (footerElement) {
        goTo(footerElement);
      } else {
        stage.scrollTo({ top: stage.scrollHeight, behavior: "smooth" });
      }
      return;
    }

    // 3) Find the section by its content (text or image) in the preview.
    //    Header, menu and footer are ignored so a menu link never matches.
    const hints = getSectionHints(sectionId);
    const isIgnored = (node) => node.closest("header, nav, footer");

    const textNodes = Array.from(
      stage.querySelectorAll(
        "h1, h2, h3, h4, h5, h6, p, span, strong, a, li, div, label"
      )
    ).filter(
      (node) =>
        !isIgnored(node) &&
        (node.children.length === 0 || /^H[1-6]$/.test(node.tagName))
    );

    const imageNodes = Array.from(stage.querySelectorAll("img")).filter(
      (node) => !isIgnored(node)
    );

    const matches = [];

    hints.texts
      .map(normalize)
      .filter((text) => text.length >= 3)
      .forEach((text) => {
        const node = textNodes.find((item) =>
          normalize(item.textContent).includes(text)
        );
        if (node) matches.push(node);
      });

    hints.images.forEach((source) => {
      const fileName = source.split("?")[0].split("/").pop();
      if (!fileName) return;

      const node = imageNodes.find((item) =>
        (item.getAttribute("src") || "").includes(fileName)
      );
      if (node) matches.push(node);
    });

    if (!matches.length) return;

    // Use the match that appears first on the page.
    matches.sort((first, second) =>
      first.compareDocumentPosition(second) &
      Node.DOCUMENT_POSITION_FOLLOWING
        ? -1
        : 1
    );

    goTo(matches[0]);
  };

  const openSection = (sectionId) => {
    setActiveSection(sectionId);
    setPanelOpen(true);

    // Wait one tick so the preview is up to date, then bring it into view.
    window.setTimeout(() => scrollPreviewToSection(sectionId), 80);
  };

  const handleLogoUpload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) return;

    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      notification.warning("Choose a JPG, PNG or WEBP image.");
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      notification.warning("Logo must be 2 MB or smaller.");
      return;
    }

    setUploadingLogo(true);

    try {
      const updated = await instituteSettingsService.uploadLogo(file);

      setInstitute((current) => ({ ...current, ...(updated || {}) }));
      setSavedInstitute((current) => ({ ...current, ...(updated || {}) }));

      notification.success("Institute logo uploaded successfully.");
    } catch (error) {
      notification.error(
        getApiErrorMessage(error) || "Unable to upload institute logo."
      );
    } finally {
      setUploadingLogo(false);
      setLogoInputKey((current) => current + 1);
    }
  };

  const addQuickLink = () => {
    if (header.quickLinks.length >= 8) {
      notification.warning("Maximum 8 quick links are allowed.");
      return;
    }

    updateHeader("quickLinks", [...header.quickLinks, { label: "", url: "" }]);
  };

  const updateQuickLink = (index, field, value) => {
    updateHeader(
      "quickLinks",
      header.quickLinks.map((item, itemIndex) =>
        itemIndex === index ? { ...item, [field]: value } : item
      )
    );
  };

  const removeQuickLink = (index) => {
    updateHeader(
      "quickLinks",
      header.quickLinks.filter((_, itemIndex) => itemIndex !== index)
    );
  };

  /* ---------------------------------------------------------------- */
  /* Validation + Save                                                 */
  /* ---------------------------------------------------------------- */

  const validateHeader = () => {
    if (header.showLoginButton && !header.loginButtonLabel.trim()) {
      notification.warning("Enter the Login button label.");
      return false;
    }

    if (header.showEnquiryButton && !header.enquiryButtonLabel.trim()) {
      notification.warning("Enter the Enquiry button label.");
      return false;
    }

    if (
      header.quickLinks.some((item) => !item.label.trim() || !item.url.trim())
    ) {
      notification.warning("Complete or remove every empty quick link.");
      return false;
    }

    if (header.socialLinks.some((item) => !item.url.trim())) {
      notification.warning("Complete or remove every empty social link.");
      return false;
    }

    return true;
  };

  /* Shows a warning, jumps to the section and returns false. */
  const failValidation = (sectionId, message) => {
    notification.warning(message);
    openSection(sectionId);
    return false;
  };

  const validateAll = () => {
    if (!validateHeader()) return false;

    const invalidMenuItem = (menu.items || []).some(
      (item) =>
        !item.label?.trim() ||
        !item.url?.trim() ||
        (item.children || []).some(
          (child) => !child.label?.trim() || !child.url?.trim()
        )
    );

    if (invalidMenuItem) {
      return failValidation(
        "menu",
        "Complete or remove every empty menu and submenu item."
      );
    }

    const invalidCategoryHighlight = (categoryHighlights.items || []).some(
      (item) => !item.title?.trim() || !item.description?.trim()
    );

    if (invalidCategoryHighlight) {
      return failValidation(
        "categories",
        "Complete the title and description of every highlight, or remove the incomplete item."
      );
    }

    const invalidStudyResource = (studyResources.items || []).some(
      (item) =>
        !item.imageUrl?.trim() ||
        !item.imageVersion?.trim() ||
        !item.title?.trim() ||
        !item.description?.trim() ||
        !item.buttonText?.trim() ||
        !item.buttonUrl?.trim()
    );

    if (invalidStudyResource) {
      return failValidation(
        "resources",
        "Complete the image, title, description and button details of every Study Resource card, or remove the incomplete card."
      );
    }

    if (certificateSection.enabled) {
      const hasInvalidListItem = (certificateSection.listItems || []).some(
        (item) => !item.text?.trim()
      );

      if (
        !certificateSection.imageUrl?.trim() ||
        !certificateSection.imageVersion?.trim() ||
        !certificateSection.title?.trim() ||
        !certificateSection.description?.trim() ||
        !certificateSection.buttonText?.trim() ||
        hasInvalidListItem ||
        (certificateSection.buttonAction === "url" &&
          !certificateSection.externalUrl?.trim())
      ) {
        return failValidation(
          "certificate",
          "Complete the Certificate Section image, title, description, list items and button settings before enabling it."
        );
      }
    }

    // Partners
    if (!partners.heading?.trim()) {
      return failValidation("partners", "Please enter the Partners heading.");
    }

    if (
      !Number.isInteger(Number(partners.visibleCount)) ||
      Number(partners.visibleCount) < 1 ||
      Number(partners.visibleCount) > 8
    ) {
      return failValidation(
        "partners",
        "Choose a desktop logo display count between 1 and 8."
      );
    }

    if (
      (partners.logos || []).some(
        (logo) => !logo.imageUrl?.trim() || !logo.imageVersion?.trim()
      )
    ) {
      return failValidation(
        "partners",
        "Upload a JPG image for every partner logo before saving."
      );
    }

    if ((partners.logos || []).length > 20) {
      return failValidation(
        "partners",
        "Maximum 20 partner logos are allowed."
      );
    }

    // Placement stories
    if (!placementStories.heading?.trim()) {
      return failValidation(
        "placements",
        "Please enter the Placement Stories heading."
      );
    }

    if ((placementStories.stories || []).length > 20) {
      return failValidation(
        "placements",
        "Maximum 20 placement stories are allowed."
      );
    }

    if (
      (placementStories.stories || []).some(
        (story) =>
          !story.imageUrl?.trim() ||
          !story.imageVersion?.trim() ||
          !story.title?.trim() ||
          !story.description?.trim()
      )
    ) {
      return failValidation(
        "placements",
        "Complete the image, title and description of every placement story, or remove the incomplete story."
      );
    }

    // Our team
    if (!team.heading?.trim()) {
      return failValidation("team", "Please enter the Our Team heading.");
    }

    if ((team.members || []).length > 20) {
      return failValidation("team", "Maximum 20 team members are allowed.");
    }

    if (
      (team.members || []).some(
        (member) =>
          !member.imageUrl?.trim() ||
          !member.imageVersion?.trim() ||
          !member.name?.trim() ||
          !member.designation?.trim()
      )
    ) {
      return failValidation(
        "team",
        "Complete the image, name and designation of every team member, or remove the incomplete member."
      );
    }

    // Free videos
    if (!freeVideos.heading?.trim()) {
      return failValidation(
        "videos",
        "Please enter the Free Videos heading."
      );
    }

    if ((freeVideos.videos || []).length > 20) {
      return failValidation("videos", "Maximum 20 free videos are allowed.");
    }

    if (
      (freeVideos.videos || []).some(
        (video) => !video.title?.trim() || !video.videoUrl?.trim()
      )
    ) {
      return failValidation(
        "videos",
        "Complete the title and YouTube URL of every video, or remove the incomplete video."
      );
    }

    return true;
  };

  const handleSaveDraft = async () => {
    if (!validateAll()) return;

    setSaving(true);

    try {
      const institutePayload = {
        instituteName: institute.instituteName,
        email: institute.email,
        phone: institute.phone,
        alternatePhone: institute.alternatePhone,
        website: institute.website,
        address: institute.address,
      };

      const [
        savedHeaderData,
        savedInstituteData,
        savedMenuData,
        savedCategoryData,
        savedCourseCategoryData,
        savedTrendingCourseData,
        savedStudyResourceData,
        savedCertificateSectionData,
        savedPartnerData,
        savedPlacementStoriesData,
        savedTeamData,
        savedFreeVideoData,
        savedCareerData,
        savedTestimonialData,
        savedContactUsData,
        savedFooterData,
        savedAboutSectionData,
      ] = await Promise.all([
        websiteEditorService.updateHeaderSettings(header),
        instituteSettingsService.updateSettings(institutePayload),
        websiteEditorService.updateMenuSettings(menu),
        websiteEditorService.updateCategoryHighlights(categoryHighlights),
        websiteEditorService.updateCourseCategorySettings(courseCategories),
        websiteEditorService.updateTrendingCourseSettings(trendingCourses),
        websiteEditorService.updateStudyResourcesSettings(studyResources),
        websiteEditorService.updateCertificateSectionSettings(
          certificateSection
        ),
        websiteEditorService.updatePartnerSettings(partners),
        websiteEditorService.updatePlacementStoriesSettings(placementStories),
        websiteEditorService.updateTeamSettings(team),
        websiteEditorService.updateFreeVideoSettings(freeVideos),
        websiteEditorService.updateCareerSettings(careers),
        websiteEditorService.updateTestimonialSettings(testimonials),
        contactUsService.updateContactSettings(contactUs),
        websiteEditorService.updateFooterSettings(footerSettings),
        websiteEditorService.updateAboutSectionSettings(aboutSection),
      ]);

      const nextHeader = {
        ...initialHeader,
        ...(savedHeaderData || header),
      };
      setHeader(nextHeader);
      setSavedHeader(nextHeader);

      const nextInstitute = {
        ...institute,
        ...(savedInstituteData || {}),
      };
      setInstitute(nextInstitute);
      setSavedInstitute(nextInstitute);

      const nextMenu = {
        items: Array.isArray(savedMenuData?.items)
          ? savedMenuData.items
          : menu.items,
      };
      setMenu(nextMenu);
      setSavedMenu(nextMenu);

      const nextCategoryHighlights = {
        items: Array.isArray(savedCategoryData?.items)
          ? savedCategoryData.items
          : categoryHighlights.items,
      };
      setCategoryHighlights(nextCategoryHighlights);
      setSavedCategoryHighlights(nextCategoryHighlights);

      const nextCourseCategories = {
        selectedCategoryIds: Array.isArray(
          savedCourseCategoryData?.selectedCategoryIds
        )
          ? savedCourseCategoryData.selectedCategoryIds.map(String)
          : courseCategories.selectedCategoryIds,
      };
      setCourseCategories(nextCourseCategories);
      setSavedCourseCategories(nextCourseCategories);

      const nextTrendingCourses = {
        selectedCourseIds: Array.isArray(
          savedTrendingCourseData?.selectedCourseIds
        )
          ? savedTrendingCourseData.selectedCourseIds.map(String)
          : trendingCourses.selectedCourseIds,
      };
      setTrendingCourses(nextTrendingCourses);
      setSavedTrendingCourses(nextTrendingCourses);

      const nextStudyResources = {
        items: Array.isArray(savedStudyResourceData?.items)
          ? withOrder(savedStudyResourceData.items)
          : studyResources.items,
      };
      setStudyResources(nextStudyResources);
      setSavedStudyResources(nextStudyResources);

      const nextCertificateSection = {
        ...initialCertificateSection,
        ...(savedCertificateSectionData || certificateSection),
        listItems: Array.isArray(savedCertificateSectionData?.listItems)
          ? withOrder(savedCertificateSectionData.listItems)
          : certificateSection.listItems,
      };
      setCertificateSection(nextCertificateSection);
      setSavedCertificateSection(nextCertificateSection);

      const nextPartners = {
        ...initialPartners,
        ...(savedPartnerData || partners),
        logos: Array.isArray(savedPartnerData?.logos)
          ? withOrder(savedPartnerData.logos)
          : partners.logos,
      };
      setPartners(nextPartners);
      setSavedPartners(nextPartners);

      const nextPlacementStories = {
        ...initialPlacementStories,
        ...(savedPlacementStoriesData || placementStories),
        stories: Array.isArray(savedPlacementStoriesData?.stories)
          ? withOrderAndVisibility(savedPlacementStoriesData.stories)
          : placementStories.stories,
      };
      setPlacementStories(nextPlacementStories);
      setSavedPlacementStories(nextPlacementStories);

      const nextTeam = {
        ...initialTeam,
        ...(savedTeamData || team),
        members: Array.isArray(savedTeamData?.members)
          ? withOrderAndVisibility(savedTeamData.members)
          : team.members,
      };
      setTeam(nextTeam);
      setSavedTeam(nextTeam);

      const nextFreeVideos = {
        ...initialFreeVideos,
        ...(savedFreeVideoData || freeVideos),
        videos: Array.isArray(savedFreeVideoData?.videos)
          ? withOrderAndVisibility(savedFreeVideoData.videos)
          : freeVideos.videos,
      };
      setFreeVideos(nextFreeVideos);
      setSavedFreeVideos(nextFreeVideos);

      const nextCareers = {
        ...initialCareers,
        ...(savedCareerData || careers),
        jobs: Array.isArray(savedCareerData?.jobs)
          ? withOrderAndVisibility(savedCareerData.jobs).map((job) => ({
              ...job,
              skills: Array.isArray(job.skills) ? job.skills : [],
            }))
          : careers.jobs,
      };
      setCareers(nextCareers);
      setSavedCareers(nextCareers);

      const nextTestimonials = {
        ...initialTestimonials,
        ...(savedTestimonialData || testimonials),
        testimonials: Array.isArray(savedTestimonialData?.testimonials)
          ? withOrderAndVisibility(savedTestimonialData.testimonials).map(
              (item) => ({
                ...item,
                imageUrl: item.imageUrl || "",
                imageVersion: item.imageVersion || "",
              })
            )
          : testimonials.testimonials,
      };
      setTestimonials(nextTestimonials);
      setSavedTestimonials(nextTestimonials);

      const nextContactUs = {
        ...initialContactUs,
        ...(savedContactUsData || contactUs),
      };
      setContactUs(nextContactUs);
      setSavedContactUs(nextContactUs);

      const nextFooterSettings = {
        ...initialFooterSettings,
        ...(savedFooterData || footerSettings),
        columnOneLinks: Array.isArray(savedFooterData?.columnOneLinks)
          ? savedFooterData.columnOneLinks
          : footerSettings.columnOneLinks,
        columnTwoLinks: Array.isArray(savedFooterData?.columnTwoLinks)
          ? savedFooterData.columnTwoLinks
          : footerSettings.columnTwoLinks,
      };
      setFooterSettings(nextFooterSettings);
      setSavedFooterSettings(nextFooterSettings);

      const nextAboutSection = {
        ...initialAboutSection,
        ...(savedAboutSectionData || aboutSection),
        tabs: Array.isArray(savedAboutSectionData?.tabs)
          ? savedAboutSectionData.tabs
          : aboutSection.tabs,
      };

      setAboutSection(nextAboutSection);
      setSavedAboutSection(nextAboutSection);

      notification.success("Website editor settings saved successfully.");
    } catch (error) {
      notification.error(
        getApiErrorMessage(error) ||
          "Unable to save website editor settings."
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDiscard = async () => {
    if (!hasUnsavedChanges) {
      await loadSettings();
      return;
    }

    const confirmed = await notification.confirm({
      title: "Discard unsaved changes?",
      text: "All unsaved changes in the Website Editor will be discarded.",
      icon: "warning",
      confirmText: "Discard Changes",
      cancelText: "Continue Editing",
      confirmButtonColor: "#dc2626",
    });

    if (!confirmed) return;

    setHeader(savedHeader);
    setInstitute(savedInstitute);
    setMenu(savedMenu);
    setCategoryHighlights(savedCategoryHighlights);
    setCourseCategories(savedCourseCategories);
    setTrendingCourses(savedTrendingCourses);
    setStudyResources(savedStudyResources);
    setCertificateSection(savedCertificateSection);
    setPartners(savedPartners);
    setPlacementStories(savedPlacementStories);
    setTeam(savedTeam);
    setFreeVideos(savedFreeVideos);
    setCareers(savedCareers);
    setTestimonials(savedTestimonials);
    setContactUs(savedContactUs);
    setFooterSettings(savedFooterSettings);
  };

  const openPreviewInNewTab = () => {
    if (hasUnsavedChanges) {
      notification.warning(
        "Please save your changes before opening the new-tab preview."
      );
      return;
    }

    window.open("/website-preview", "_blank", "noopener,noreferrer");
  };

  /* ---------------------------------------------------------------- */
  /* Section content renderer                                          */
  /* ---------------------------------------------------------------- */

  const renderSectionControls = (section) => {
    switch (section.id) {
      case "header":
        return (
          <HeaderControls
            header={header}
            institute={institute}
            logoUrl={logoUrl}
            uploadingLogo={uploadingLogo}
            logoInputKey={logoInputKey}
            onHeaderChange={updateHeader}
            onInstituteChange={updateInstitute}
            onLogoUpload={handleLogoUpload}
            onAddQuickLink={addQuickLink}
            onUpdateQuickLink={updateQuickLink}
            onRemoveQuickLink={removeQuickLink}
          />
        );
      case "menu":
        return <MenuControls menu={menu} onChange={updateMenu} />;
      case "banner":
        return (
          <BannerControls
            slides={bannerSlides}
            uploading={uploadingBanner}
            onUpload={handleBannerUpload}
            onDelete={handleBannerDelete}
            onReorder={handleBannerReorder}
          />
        );
      case "categories":
        return (
          <CategoryHighlightsControls
            items={categoryHighlights.items}
            onChange={updateCategoryHighlights}
            onUploadIcon={uploadCategoryHighlightIcon}
          />
        );
      case "about":
        return (
          <AboutSectionControls
            settings={aboutSection}
            onChange={setAboutSection}
            onUploadImage={uploadAboutSectionImage}
          />
        );
      case "coursescategory":
        return (
          <CourseCategoriesControls
            categories={availableCourseCategories}
            selectedCategoryIds={courseCategories.selectedCategoryIds}
            onChange={updateCourseCategories}
          />
        );
      case "courses":
        return (
          <TrendingCoursesControls
            courses={availableTrendingCourses}
            selectedCourseIds={trendingCourses.selectedCourseIds}
            onChange={updateTrendingCourses}
          />
        );
      case "resources":
        return (
          <StudyResourcesControls
            items={studyResources.items}
            onChange={updateStudyResources}
            onUploadImage={uploadStudyResourceImage}
          />
        );
      case "certificate":
        return (
          <CertificateSectionControls
            settings={certificateSection}
            onChange={updateCertificateSection}
            onUploadImage={uploadCertificateSectionImage}
          />
        );
      case "partners":
        return (
          <PartnersControls
            settings={partners}
            onChange={updatePartners}
            onUploadLogo={uploadPartnerLogo}
          />
        );
      case "placements":
        return (
          <PlacementStoriesControls
            settings={placementStories}
            onChange={updatePlacementStories}
            onUploadImage={uploadPlacementStoryImage}
          />
        );
      case "team":
        return (
          <OurTeamControls
            settings={team}
            onChange={updateTeam}
            onUploadImage={uploadTeamMemberImage}
          />
        );
      case "videos":
        return (
          <FreeVideosControls
            settings={freeVideos}
            onChange={updateFreeVideos}
          />
        );
      case "careers":
        return (
          <CareersControls settings={careers} onChange={updateCareers} />
        );
      case "testimonials":
        return (
          <TestimonialsControls
            settings={testimonials}
            onChange={updateTestimonials}
            onUploadImage={uploadTestimonialImage}
          />
        );
      case "contact":
        return (
          <ContactUsControls
            settings={contactUs}
            contact={institute}
            onChange={setContactUs}
          />
        );
      case "footer":
        return (
          <FooterControls
            settings={footerSettings}
            institute={institute}
            logoUrl={logoUrl}
            onChange={setFooterSettings}
            socialLinks={header.socialLinks || []}
            onSocialLinksChange={(socialLinks) =>
              setHeader((current) => ({ ...current, socialLinks }))
            }
          />
        );
      case "site-settings":
        return <SiteSettingsControls />;
      case "policies":
        return <WebsitePoliciesControls />;
      case "payment-details":
        return <PaymentDetailsManagement embedded />;
      case "academic-calendar":
        return <AcademicCalendarControls />;
      default:
        return (
          <div className="we-coming-soon">
            <span>Phase {section.phase}</span>
            <p>
              {section.label} editor will be implemented in its own
              development phase.
            </p>
          </div>
        );
    }
  };

  /* ---------------------------------------------------------------- */
  /* Render                                                            */
  /* ---------------------------------------------------------------- */

  if (loading) {
    return (
      <div className="website-editor-loading">
        <FiRefreshCw className="we-spin" />
        Loading Website Editor...
      </div>
    );
  }

  return (
    <div className="website-editor">
      <aside className="website-editor-sidebar">
        <div className="we-side-header">
          <button
            type="button"
            className="website-editor-back"
            onClick={() => navigate("/admin/dashboard")}
            title="Back to Admin"
            aria-label="Back to Admin"
          >
            <FiArrowLeft />
          </button>

          <div className="we-side-title">
            <strong>Website Editor</strong>
            <small>Manage your website</small>
          </div>

          {hasUnsavedChanges && (
            <span className="we-unsaved-badge">Unsaved</span>
          )}
        </div>

        {panelOpen && selectedSection ? (
          <>
            <div className="we-panel-head">
              <button
                type="button"
                className="we-panel-back"
                onClick={() => setPanelOpen(false)}
              >
                <FiChevronLeft />
                All sections
              </button>

              <h2 className="we-panel-title">{selectedSection.label}</h2>

              {selectedSection.desc && (
                <p className="we-panel-desc">{selectedSection.desc}</p>
              )}
            </div>

            <div className="we-panel-body" key={selectedSection.id}>
              {renderSectionControls(selectedSection)}
            </div>
          </>
        ) : (
          <>
            <div className="we-sidebar-search">
              <FiSearch />
              <input
                type="text"
                placeholder="Search sections"
                value={sectionQuery}
                onChange={(event) => setSectionQuery(event.target.value)}
              />
            </div>

            <nav className="we-nav">
              {filteredSections.length === 0 && (
                <div className="we-no-results">
                  No sections match "{sectionQuery}".
                </div>
              )}

              {filteredSections.map((section, index) => {
                const Icon = section.icon;
                const showGroupLabel =
                  !sectionQuery.trim() &&
                  (index === 0 ||
                    filteredSections[index - 1].group !== section.group);

                return (
                  <div key={section.id}>
                    {showGroupLabel && (
                      <div className="we-section-group-label">
                        {section.group}
                      </div>
                    )}

                    <button
                      type="button"
                      className={`we-nav-item ${
                        activeSection === section.id ? "active" : ""
                      }`}
                      onClick={() => openSection(section.id)}
                    >
                      <span className="we-nav-icon">
                        <Icon />
                      </span>
                      <span className="we-nav-label">{section.label}</span>
                      <FiChevronRight className="we-nav-arrow" />
                    </button>
                  </div>
                );
              })}
            </nav>
          </>
        )}

        {!(panelOpen && activeSection === "payment-details") && (
          <div className="website-editor-sidebar-actions">
            <button
              type="button"
              className="we-discard-button"
              onClick={handleDiscard}
              disabled={saving}
            >
              <FiX />
              Discard
            </button>

            <button
              type="button"
              className="we-save-button"
              onClick={handleSaveDraft}
              disabled={saving || uploadingLogo}
            >
              {saving ? <FiRefreshCw className="we-spin" /> : <FiSave />}
              {saving ? "Saving..." : "Save Draft"}
            </button>
          </div>
        )}
      </aside>

      <main className="website-editor-main">
        {/* <div className="website-editor-preview-toolbar">
          <div>
            <span>WEBSITE PREVIEW</span>
            <h1>{selectedSection?.label || "Website Editor"}</h1>
            <p>Changes appear here while you edit the sidebar controls.</p>
          </div>

          <div className="we-preview-toolbar-actions">
            <div className="we-device-controls">
              <button
                type="button"
                className={previewDevice === "desktop" ? "active" : ""}
                onClick={() => setPreviewDevice("desktop")}
              >
                <FiMonitor />
                <span>Desktop</span>
              </button>

              <button
                type="button"
                className={previewDevice === "tablet" ? "active" : ""}
                onClick={() => setPreviewDevice("tablet")}
              >
                <FiTablet />
                <span>Tablet</span>
              </button>

              <button
                type="button"
                className={previewDevice === "mobile" ? "active" : ""}
                onClick={() => setPreviewDevice("mobile")}
              >
                <FiSmartphone />
                <span>Mobile</span>
              </button>
            </div>

            <button
              type="button"
              className="we-open-preview-button"
              onClick={openPreviewInNewTab}
            >
              <FiExternalLink />
              Open Preview in New Tab
            </button>

            <button
              type="button"
              className="we-publish-button"
              disabled
              title="Publishing will be implemented in a later phase."
            >
              <FiLock />
              Publish
            </button>
          </div>
        </div> */}

        <div className="website-editor-preview-stage" ref={stageRef}>
          <div className={`we-preview-frame we-preview-${previewDevice}`}>
            <div className="we-preview-browser">
              <div className="we-browser-dots">
                <span />
                <span />
                <span />
              </div>

              <div className="we-browser-address">
                <FiLock />
                <span>Saved website configuration preview</span>
              </div>
            </div>

            <WebsitePreview
              header={header}
              institute={institute}
              logoUrl={logoUrl}
              menu={menu}
              banner={bannerSlides}
              categoryHighlights={categoryHighlights.items.map((item) => ({
                ...item,
                iconUrl: item.iconUrl ? getAssetUrl(item.iconUrl) : "",
              }))}
              aboutSection={{
                ...aboutSection,
                primaryImageUrl: aboutSection.primaryImageUrl
                  ? getAssetUrl(aboutSection.primaryImageUrl)
                  : "",
                secondaryImageUrl: aboutSection.secondaryImageUrl
                  ? getAssetUrl(aboutSection.secondaryImageUrl)
                  : "",
              }}
              courseCategories={availableCourseCategories
                .filter(
                  (category) =>
                    category.status === "Active" &&
                    courseCategories.selectedCategoryIds.includes(
                      String(category._id)
                    )
                )
                .map((category) => ({
                  ...category,
                  categoryIcon: category.categoryIcon
                    ? getAssetUrl(category.categoryIcon)
                    : "",
                }))}
              trendingCourses={trendingCourses.selectedCourseIds
                .map((selectedId) =>
                  availableTrendingCourses.find(
                    (course) => String(course._id) === String(selectedId)
                  )
                )
                .filter((course) => course && course.status === "Published")
                .map((course) => ({
                  ...course,
                  courseImage: course.courseImage
                    ? getAssetUrl(course.courseImage)
                    : "",
                }))}
              studyResources={studyResources.items.map((item) => ({
                ...item,
                imageUrl: item.imageUrl ? getAssetUrl(item.imageUrl) : "",
              }))}
              certificateSection={{
                ...certificateSection,
                imageUrl: certificateSection.imageUrl
                  ? getAssetUrl(certificateSection.imageUrl)
                  : "",
              }}
              partners={{
                ...partners,
                logos: (partners.logos || []).map((logo) => ({
                  ...logo,
                  imageUrl: logo.imageUrl ? getAssetUrl(logo.imageUrl) : "",
                })),
              }}
              placementStories={{
                ...placementStories,
                stories: (placementStories.stories || []).map((story) => ({
                  ...story,
                  imageUrl: story.imageUrl
                    ? getAssetUrl(story.imageUrl)
                    : "",
                })),
              }}
              team={{
                ...team,
                members: (team.members || []).map((member) => ({
                  ...member,
                  imageUrl: member.imageUrl
                    ? getAssetUrl(member.imageUrl)
                    : "",
                })),
              }}
              freeVideos={freeVideos}
              careers={careers}
              testimonials={{
                ...testimonials,
                testimonials: (testimonials.testimonials || []).map(
                  (item) => ({
                    ...item,
                    imageUrl: item.imageUrl ? getAssetUrl(item.imageUrl) : "",
                  })
                ),
              }}
              contactUs={contactUs}
              contact={institute}
              footerSettings={footerSettings}
            />
          </div>
        </div>

        <div className="website-editor-preview-footer">
          <span className="we-preview-status-dot" />
          <span>Live editor preview · Not published to the public website</span>

          {hasUnsavedChanges && <strong>Unsaved changes</strong>}
        </div>
      </main>
    </div>
  );
};

export default WebsiteEditor;