/** 关于页「个人档案」卡片的数据：MBTI、专业、近况与在读，以及各自的外链 */
export type AboutProfile = {
  mbti: string
  mbtiLink: string
  major: string
  majorLink: string
  recentDoing: string
  recentReading: string
}

const aboutProfile: AboutProfile = {
  "mbti": "",
  "mbtiLink": "",
  "major": "",
  "majorLink": "",
  "recentDoing": "",
  "recentReading": ""
}

export default aboutProfile
