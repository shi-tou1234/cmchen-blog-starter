/**
 * 关于页（src/pages/about.astro）的个人内容数据：
 * 简介、站点时间线、音乐卡片曲目、旅行地图到访城市（含经纬度）。
 * 后台「站点设置 → 个人介绍」通过 GitHub API 读取并回写本文件（见 utils/admin/site-settings.ts）。
 */
export type SiteTimelineItem = {
  date: string;
  content: string[];
};

export type MusicTrack = {
  title: string;
  artist: string;
  url: string;
};

export type TravelProvince = {
  province: string;
  city: string;
  visited: boolean;
  lat?: number;
  lng?: number;
};

export type AboutPersonal = {
  intro: string;
  siteTimeline: SiteTimelineItem[];
  musicTracks: MusicTrack[];
  travelCities: TravelProvince[];
};

const aboutPersonal: AboutPersonal = {
  "intro": "",
  "siteTimeline": [],
  "musicTracks": [],
  "travelCities": []
};

export default aboutPersonal;
