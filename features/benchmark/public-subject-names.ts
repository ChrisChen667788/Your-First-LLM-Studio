// Display-only names. Keep the upstream identifiers in recipes and API requests.
import type { interfaceText } from "@/components/layout/workspace-routes";

const subjects: Record<string, [string, string, string, string]> = {
  abstract_algebra: ["抽象代数", "抽象代數", "추상대수학", "抽象代数学"],
  anatomy: ["解剖学", "解剖學", "해부학", "解剖学"],
  astronomy: ["天文学", "天文學", "천문학", "天文学"],
  business_ethics: ["商业伦理", "商業倫理", "기업 윤리", "企業倫理"],
  clinical_knowledge: ["临床知识", "臨床知識", "임상 지식", "臨床知識"],
  college_biology: ["大学生物学", "大學生物學", "대학 생물학", "大学生物学"],
  college_chemistry: ["大学化学", "大學化學", "대학 화학", "大学化学"],
  college_computer_science: ["大学计算机科学", "大學資訊科學", "대학 컴퓨터 과학", "大学情報科学"],
  college_mathematics: ["大学数学", "大學數學", "대학 수학", "大学数学"],
  college_medicine: ["大学医学", "大學醫學", "대학 의학", "大学医学"],
  college_physics: ["大学物理", "大學物理", "대학 물리학", "大学物理学"],
  computer_security: ["计算机安全", "資訊安全", "컴퓨터 보안", "コンピュータセキュリティ"],
  conceptual_physics: ["概念物理", "概念物理", "개념 물리학", "概念物理学"],
  econometrics: ["计量经济学", "計量經濟學", "계량경제학", "計量経済学"],
  electrical_engineering: ["电气工程", "電機工程", "전기공학", "電気工学"],
  elementary_mathematics: ["初等数学", "初等數學", "초등 수학", "初等数学"],
  formal_logic: ["形式逻辑", "形式邏輯", "형식논리학", "形式論理学"],
  global_facts: ["世界常识", "世界常識", "세계 상식", "世界の一般知識"],
  high_school_biology: ["高中生物", "高中生物", "고등학교 생물", "高校生物"],
  high_school_chemistry: ["高中化学", "高中化學", "고등학교 화학", "高校化学"],
  high_school_computer_science: ["高中计算机科学", "高中資訊科學", "고등학교 컴퓨터 과학", "高校情報科学"],
  high_school_european_history: ["高中欧洲史", "高中歐洲史", "고등학교 유럽사", "高校ヨーロッパ史"],
  high_school_geography: ["高中地理", "高中地理", "고등학교 지리", "高校地理"],
  high_school_government_and_politics: [
    "高中政府与政治",
    "高中政府與政治",
    "고등학교 정부와 정치",
    "高校政治制度",
  ],
  high_school_macroeconomics: ["高中宏观经济学", "高中總體經濟學", "고등학교 거시경제학", "高校マクロ経済学"],
  high_school_mathematics: ["高中数学", "高中數學", "고등학교 수학", "高校数学"],
  high_school_microeconomics: ["高中微观经济学", "高中個體經濟學", "고등학교 미시경제학", "高校ミクロ経済学"],
  high_school_physics: ["高中物理", "高中物理", "고등학교 물리", "高校物理"],
  high_school_psychology: ["高中心理学", "高中心理學", "고등학교 심리학", "高校心理学"],
  high_school_statistics: ["高中统计学", "高中統計學", "고등학교 통계학", "高校統計学"],
  high_school_us_history: ["高中美国史", "高中美國史", "고등학교 미국사", "高校アメリカ史"],
  high_school_world_history: ["高中世界史", "高中世界史", "고등학교 세계사", "高校世界史"],
  human_aging: ["人类衰老", "人類老化", "인간 노화", "ヒトの老化"],
  human_sexuality: ["人类性学", "人類性學", "인간 성과학", "人間の性"],
  international_law: ["国际法", "國際法", "국제법", "国際法"],
  jurisprudence: ["法理学", "法理學", "법철학", "法理学"],
  logical_fallacies: ["逻辑谬误", "邏輯謬誤", "논리적 오류", "論理的誤謬"],
  machine_learning: ["机器学习", "機器學習", "머신러닝", "機械学習"],
  management: ["管理学", "管理學", "경영학", "経営学"],
  marketing: ["市场营销", "行銷學", "마케팅", "マーケティング"],
  medical_genetics: ["医学遗传学", "醫學遺傳學", "의학유전학", "医学遺伝学"],
  miscellaneous: ["综合知识", "綜合知識", "종합 지식", "総合知識"],
  moral_disputes: ["道德争议", "道德爭議", "도덕적 논쟁", "倫理上の論争"],
  moral_scenarios: ["道德情境", "道德情境", "도덕적 상황", "道徳的な場面"],
  nutrition: ["营养学", "營養學", "영양학", "栄養学"],
  philosophy: ["哲学", "哲學", "철학", "哲学"],
  prehistory: ["史前史", "史前史", "선사 시대", "先史時代"],
  professional_accounting: ["专业会计", "專業會計", "전문 회계", "会計実務"],
  professional_law: ["法律实务", "法律實務", "법률 실무", "法律実務"],
  professional_medicine: ["医学实务", "醫學實務", "의료 실무", "医療実務"],
  professional_psychology: ["专业心理学", "專業心理學", "전문 심리학", "専門心理学"],
  public_relations: ["公共关系", "公共關係", "홍보", "広報"],
  security_studies: ["安全研究", "安全研究", "안보 연구", "安全保障研究"],
  sociology: ["社会学", "社會學", "사회학", "社会学"],
  us_foreign_policy: ["美国外交政策", "美國外交政策", "미국 외교 정책", "米国外交政策"],
  virology: ["病毒学", "病毒學", "바이러스학", "ウイルス学"],
  world_religions: ["世界宗教", "世界宗教", "세계 종교", "世界の宗教"],
};
export function publicSubjectName(id: string, ui: ReturnType<typeof interfaceText>) {
  const [cn, tw, ko, ja] = subjects[id];
  const english = id.replaceAll("_", " ").replace(/\bus\b/g, "US");
  return ui(cn, english[0].toUpperCase() + english.slice(1), tw, ko, ja);
}

// The search index is locale-independent. Always save the canonical upstream ID.
export const subjectKeywords = Object.entries(subjects).map(([id, terms]) => ({
  id,
  names: [id, id.replaceAll("_", " "), ...terms],
}));
