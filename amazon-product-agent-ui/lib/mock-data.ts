export type Competitor = {
  asin: string;
  title: string;
  brand: string;
  price: number;
  rating: number;
  reviews: number;
  bsr: number | null;
  variants: number | null;
  coupon: string;
  opportunityScore: number;
  image: string;
  productUrl?: string;
  source?: string;
  opportunityTags: string[];
  riskTags: string[];
};

export const task = {
  keyword: "insulated water bottle",
  marketplace: "US",
  count: 20,
  completedAt: "2026-07-03 15:42",
  score: 78,
  grade: "B",
  suggestion: "可小批量测试",
  mockLabel: "Mock data"
};

export const competitors: Competitor[] = [
  { asin: "B0MK001A9Q", title: "Stainless Steel Insulated Water Bottle 32oz with Straw Lid", brand: "HydroPeak", price: 24.99, rating: 4.6, reviews: 18420, bsr: 1180, variants: 18, coupon: "8%", opportunityScore: 76, image: "linear-gradient(135deg,#67e8f9,#2563eb)", opportunityTags: ["高销量潜力", "价格带稳定"], riskTags: ["头部竞争"] },
  { asin: "B0MK002B7L", title: "Leakproof Sports Bottle Double Wall Vacuum 24oz", brand: "TrailSip", price: 21.49, rating: 4.3, reviews: 9205, bsr: 2470, variants: 12, coupon: "No", opportunityScore: 82, image: "linear-gradient(135deg,#34d399,#0f766e)", opportunityTags: ["价格带空白", "差异化机会"], riskTags: ["漏水差评"] },
  { asin: "B0MK003C2R", title: "Premium Insulated Bottle Fits Cup Holder BPA Free", brand: "ColdNova", price: 29.99, rating: 4.7, reviews: 32144, bsr: 860, variants: 24, coupon: "5%", opportunityScore: 69, image: "linear-gradient(135deg,#a78bfa,#4c1d95)", opportunityTags: ["高评价"], riskTags: ["品牌集中"] },
  { asin: "B0MK004D5S", title: "Wide Mouth Vacuum Bottle Easy Clean 40oz", brand: "NorthMug", price: 34.99, rating: 4.5, reviews: 15603, bsr: 1522, variants: 20, coupon: "10%", opportunityScore: 74, image: "linear-gradient(135deg,#fb923c,#7c2d12)", opportunityTags: ["大容量热卖"], riskTags: ["物流成本"] },
  { asin: "B0MK005E1K", title: "Kids Insulated Water Bottle with Silicone Boot", brand: "MiniQuench", price: 18.99, rating: 4.2, reviews: 6110, bsr: 4580, variants: 9, coupon: "No", opportunityScore: 80, image: "linear-gradient(135deg,#f472b6,#be123c)", opportunityTags: ["低价切入", "配件机会"], riskTags: ["材质质疑"] },
  { asin: "B0MK006F4P", title: "Travel Water Bottle with Carry Handle and Straw", brand: "OasisLoop", price: 26.99, rating: 4.4, reviews: 13277, bsr: 1942, variants: 16, coupon: "12%", opportunityScore: 78, image: "linear-gradient(135deg,#22d3ee,#14b8a6)", opportunityTags: ["高销量潜力"], riskTags: ["同质化"] },
  { asin: "B0MK007G8T", title: "Slim Insulated Bottle for Gym and Office 20oz", brand: "UrbanIce", price: 19.99, rating: 4.6, reviews: 8032, bsr: 3310, variants: 10, coupon: "5%", opportunityScore: 85, image: "linear-gradient(135deg,#c4b5fd,#06b6d4)", opportunityTags: ["价格带空白", "高评价"], riskTags: ["容量较小"] },
  { asin: "B0MK008H3V", title: "Extra Durable Stainless Bottle No Sweat Coating", brand: "SteelNest", price: 27.49, rating: 4.1, reviews: 22108, bsr: 1290, variants: 14, coupon: "No", opportunityScore: 88, image: "linear-gradient(135deg,#facc15,#ea580c)", opportunityTags: ["低评分高评论", "改良机会"], riskTags: ["不耐用差评"] },
  { asin: "B0MK009J6W", title: "Insulated Bottle with Paracord Handle 32oz", brand: "CampCove", price: 28.99, rating: 4.5, reviews: 10744, bsr: 2104, variants: 15, coupon: "7%", opportunityScore: 72, image: "linear-gradient(135deg,#84cc16,#166534)", opportunityTags: ["户外场景"], riskTags: ["配件复杂"] },
  { asin: "B0MK010K9X", title: "Reusable Vacuum Bottle with Spout Lid 30oz", brand: "ClearTrail", price: 23.99, rating: 4.0, reviews: 16710, bsr: 1850, variants: 11, coupon: "No", opportunityScore: 84, image: "linear-gradient(135deg,#38bdf8,#1e3a8a)", opportunityTags: ["差评集中", "销量较高"], riskTags: ["清洗困难"] },
  { asin: "B0MK011L2Z", title: "BPA Free Stainless Bottle Dishwasher Safe", brand: "PureSwell", price: 31.99, rating: 4.8, reviews: 19480, bsr: 990, variants: 22, coupon: "No", opportunityScore: 66, image: "linear-gradient(135deg,#e879f9,#6d28d9)", opportunityTags: ["高评价"], riskTags: ["溢价竞争"] },
  { asin: "B0MK012M6N", title: "Affordable Sports Water Bottle 26oz", brand: "FitDrip", price: 16.99, rating: 3.9, reviews: 9980, bsr: 3070, variants: 8, coupon: "15%", opportunityScore: 79, image: "linear-gradient(135deg,#fb7185,#f97316)", opportunityTags: ["低价测试"], riskTags: ["评分偏低"] },
  { asin: "B0MK013N1C", title: "Powder Coated Vacuum Water Bottle 40oz", brand: "FrostBay", price: 32.49, rating: 4.4, reviews: 12602, bsr: 1712, variants: 19, coupon: "No", opportunityScore: 71, image: "linear-gradient(135deg,#93c5fd,#312e81)", opportunityTags: ["大容量热卖"], riskTags: ["运输破损"] },
  { asin: "B0MK014P5D", title: "One Hand Open Insulated Bottle for Commuting", brand: "MetroHydra", price: 25.49, rating: 4.2, reviews: 7186, bsr: 4102, variants: 7, coupon: "6%", opportunityScore: 86, image: "linear-gradient(135deg,#2dd4bf,#0f172a)", opportunityTags: ["结构创新", "通勤场景"], riskTags: ["结构专利需排查"] },
  { asin: "B0MK015Q8E", title: "Bottle Bundle with Two Lids and Cleaning Brush", brand: "BundleSip", price: 27.99, rating: 4.3, reviews: 5544, bsr: 5020, variants: 6, coupon: "10%", opportunityScore: 81, image: "linear-gradient(135deg,#fcd34d,#0f766e)", opportunityTags: ["套装机会"], riskTags: ["包装成本"] },
  { asin: "B0MK016R4F", title: "Minimalist Insulated Water Bottle 22oz", brand: "QuietFlask", price: 22.99, rating: 4.6, reviews: 4312, bsr: 6800, variants: 5, coupon: "No", opportunityScore: 77, image: "linear-gradient(135deg,#94a3b8,#111827)", opportunityTags: ["设计简洁"], riskTags: ["需求待验证"] }
];

export const scoreDimensions = [
  { name: "市场需求", value: 25, score: 84 },
  { name: "竞争强度", value: 20, score: 61 },
  { name: "利润空间", value: 20, score: 76 },
  { name: "差异化机会", value: 15, score: 88 },
  { name: "风险可控性", value: 10, score: 70 },
  { name: "供应链可行性", value: 10, score: 82 }
];

export const painPoints = [
  { name: "漏水", frequency: 32, severity: "高", summary: "杯盖密封圈偏软，倒置或背包晃动后出现渗漏。", suggestion: "升级双层硅胶圈并增加锁扣提示结构。" },
  { name: "清洗困难", frequency: 24, severity: "中", summary: "吸管和杯盖死角多，用户担心长期残留异味。", suggestion: "减少缝隙，附赠细刷，强调可拆洗结构。" },
  { name: "材质廉价", frequency: 18, severity: "中", summary: "部分用户反馈表面涂层易刮、塑料件手感弱。", suggestion: "提高粉末喷涂耐磨等级，替换关键塑料件。" },
  { name: "不耐用", frequency: 15, severity: "高", summary: "掉落后杯盖开裂、提手松动，是高评论低评分产品的集中问题。", suggestion: "强化铰链与提手受力点，做跌落测试卖点。" },
  { name: "包装破损", frequency: 11, severity: "低", summary: "运输中盒角压损，礼品场景差评明显。", suggestion: "增加内托和防震袋，优化 FBA 外箱尺寸。" }
];

export const sellingPoints = [
  { name: "Leakproof", heat: 91, count: 14 },
  { name: "BPA Free", heat: 86, count: 13 },
  { name: "Double Wall Insulated", heat: 84, count: 12 },
  { name: "Fits Cup Holder", heat: 73, count: 9 },
  { name: "Lightweight", heat: 68, count: 8 },
  { name: "Easy to Carry", heat: 64, count: 7 }
];

export const priceDistribution = [
  { bucket: "$15-20", count: 3 },
  { bucket: "$20-25", count: 5 },
  { bucket: "$25-30", count: 5 },
  { bucket: "$30-35", count: 3 },
  { bucket: "$35+", count: 1 }
];

export const riskShare = [
  { name: "竞争", value: 32 },
  { name: "价格", value: 18 },
  { name: "物流", value: 16 },
  { name: "合规", value: 12 },
  { name: "侵权", value: 14 },
  { name: "退货", value: 8 }
];

export const risks = [
  { type: "竞争风险", level: "高", text: "头部品牌 Review 基数大，广告出价和自然排名竞争强。", advice: "避开正面硬刚，优先切杯盖结构和清洗体验。" },
  { type: "价格风险", level: "中", text: "主流价格带集中在 $21-$29，低价产品有 Coupon 压力。", advice: "用套装和配件提高客单价，而不是单纯降价。" },
  { type: "物流风险", level: "中", text: "40oz 大容量体积重偏高，包装防护会影响 FBA 成本。", advice: "控制外箱尺寸，优先验证 24oz/32oz 规格。" },
  { type: "合规风险", level: "低", text: "食品接触材料需关注 BPA Free、LFGB/FDA 声明一致性。", advice: "上线前保留供应商检测文件，本模块仅作风险提示。" },
  { type: "侵权风险", level: "中", text: "部分杯盖、外观轮廓可能接近 Stanley / Owala 热门结构。", advice: "做外观和结构专利初筛，本模块不输出确定性法律结论。" },
  { type: "退货风险", level: "中", text: "漏水、杯盖损坏、尺寸不符会直接带来退货和差评。", advice: "首批样品重点做密封、跌落、洗碗机兼容测试。" }
];

export const historyTasks = [
  { keyword: "insulated water bottle", marketplace: "US", createdAt: "2026-07-03 15:05", status: "已完成", score: 78, export: "PDF / Word" },
  { keyword: "dog water bottle", marketplace: "US", createdAt: "2026-07-02 18:21", status: "已完成", score: 72, export: "PDF" },
  { keyword: "portable blender", marketplace: "UK", createdAt: "2026-07-01 09:12", status: "已完成", score: 64, export: "Markdown" },
  { keyword: "travel makeup bag", marketplace: "DE", createdAt: "2026-06-29 22:44", status: "失败", score: 0, export: "-" },
  { keyword: "desk cable organizer", marketplace: "JP", createdAt: "2026-06-27 14:33", status: "已完成", score: 81, export: "Word" }
];

export const reportSections = [
  ["产品概述", "本报告基于 mock data，对关键词 insulated water bottle 的 Amazon US 竞品格局、用户痛点、利润空间和风险进行结构化评估。"],
  ["市场机会", "需求稳定，价格带集中在 $20-$30。低评分高评论产品暴露了防漏、清洗和耐用性改良机会。"],
  ["竞品格局", "头部品牌评论壁垒明显，但中腰部产品在杯盖结构、套装配件和通勤场景上仍有切入空间。"],
  ["价格区间", "建议售价 $24.99-$29.99。该区间可覆盖主流需求，同时保留套装和材质升级的利润空间。"],
  ["用户痛点", "差评主要集中在漏水、清洗困难、材质廉价、不耐用和包装破损。"],
  ["差异化方案", "核心改良方向：防漏杯盖、易清洗结构、防滑底座、可替换吸管、耐磨粉末涂层。"],
  ["利润测算", "在目标售价 $27.99、采购成本 $7.60、FBA $4.20、ACOS 18% 的假设下，净利率约 20%-24%。"],
  ["风险提示", "主要风险为头部品牌集中、杯盖结构侵权不确定性、物流体积重和漏水退货。合规与侵权分析仅作风险提示，不构成法律结论。"],
  ["供应链建议", "优先寻找具备食品接触材料检测、杯盖模具改良能力和小批量打样能力的供应商。"],
  ["最终建议", "产品机会评级：B+。建议策略：小批量测试。首批验证应围绕防漏、易清洗、包装保护和差异化外观展开。"]
];
