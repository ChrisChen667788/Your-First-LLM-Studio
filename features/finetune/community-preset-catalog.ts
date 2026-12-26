import { normalizeLocale } from "@/lib/i18n";
import { trainingText } from "./localized-copy";
import type {
  AgentFineTuneDataset,
  AgentFineTuneDatasetQuality,
  AgentFineTuneUpstreamDatasetCandidate,
} from "@/lib/agent/types";
import type {
  CommunityDatasetPreset,
  PresetDatasetSaveMetadata,
} from "./setup-state";
import { normalizeFineTuneSlug } from "./preview-builders";

export const COMMUNITY_DATASET_PRESETS: CommunityDatasetPreset[] = [
  {
    id: "first-llm-studio-starter-960",
    label: {
      en: "First LLM Studio long-run 960",
      zh: "First LLM Studio 长轮次 960",
      "zh-TW": "First LLM Studio 長輪次 960",
      ko: "First LLM Studio 장시간 학습 960",
      ja: "First LLM Studio 長時間学習 960",
    },
    description: {
      en: "A bundled long-run starter for 800-1,000 optimizer steps, covering compare, benchmark, runtime, retrieval, fine-tune, model discovery, provider, and release workflows.",
      zh: "内置长轮次示例，适合 800-1,000 个优化步，覆盖对比、评测、运行时、检索、微调、模型发现、服务商和发布工作流。",
      "zh-TW": "內置長輪次示例，適合 800-1,000 個優化步，覆蓋對比、評測、執行階段、檢索、微調、模型發現、服務商和發佈工作流。",
      ko: "비교, 평가, 검색, 미세 조정, 모델 탐색, 게시를 다루는 내장 데이터입니다. 800~1,000스텝에 적합합니다.",
      ja: "比較、評価、検索、微調整、モデル検出、公開を扱う内蔵データ。800～1,000 ステップ向けです。",
    },
    bestFor: {
      en: "Default long-run beginner path when 8-row smoke data is too small and external community data still needs conversion.",
      zh: "当 8 行基础测试数据太小、外部社区数据又还要转换时，作为默认长轮次新手路径。",
      "zh-TW": "當 8 行基礎測試資料太小、外部社群資料又還要轉換時，作為預設長輪次新手路徑。",
      ko: "8행의 기본 테스트보다 긴 학습을 시도할 때",
      ja: "8 行の動作確認より長い学習を試したい場合。",
    },
    source: "Bundled",
    sourceUrl: "https://github.com/ChrisChen667788/Your-First-LLM-Studio/blob/main/data/fine-tune/first-llm-studio-starter-960.jsonl",
    docsUrl: "https://github.com/ChrisChen667788/Your-First-LLM-Studio/blob/main/docs/fine-tune-dataset-presets.md",
    localPath: "data/fine-tune/first-llm-studio-starter-960.jsonl",
    format: "instruction-jsonl",
    upstreamQuery:
      "first llm studio local agent compare benchmark fine tune long run starter",
    sampleCount: 960,
    bootstrapRows: 960,
    recommendedSamples: 960,
    recommendedEpochs: 4,
    recommendedSteps: {
      en: "About 960 optimizer steps with batch 4, grad accumulation 1, and 10% validation split.",
      zh: "批大小 4、梯度累积 1、10% 验证集时，约 960 个优化步。",
      "zh-TW": "批次大小 4、梯度累積 1、10% 驗證集時，約 960 個優化步。",
      ko: "배치 4, 그래디언트 누적 1, 검증 10%로 약 960스텝",
      ja: "バッチ 4、勾配累積 1、検証 10% で約 960 ステップ。",
    },
    difficulty: {
      en: "Best default",
      zh: "最佳默认",
      "zh-TW": "最佳預設",
      ko: "권장",
      ja: "推奨",
    },
    license: "Project sample data",
    recipeNotes: {
      en: "Use this for the first satisfying long local run. It is large enough for hundreds to 1k steps without requiring external dataset conversion.",
      zh: "第一次想认真跑长轮次本地微调时优先用它。样本量足够支撑数百到约 1k 步，且不需要外部数据转换。",
      "zh-TW": "第一次想認真跑長輪次本機微調時優先用它。樣本量足夠支撐數百到約 1k 步，且不需要外部資料轉換。",
      ko: "외부 데이터 변환 없이 수백~약 1,000스텝의 미세 조정을 시도할 수 있습니다.",
      ja: "変換なしで数百～約 1,000 ステップの微調整を試せます。",
    },
  },
  {
    id: "first-llm-studio-starter-384",
    label: {
      en: "First LLM Studio starter 384",
      zh: "First LLM Studio 新手默认 384",
      "zh-TW": "First LLM Studio 新手預設 384",
      ko: "First LLM Studio 입문 384",
      ja: "First LLM Studio 入門 384",
    },
    description: {
      en: "A bundled, project-shaped SFT starter with compare, benchmark, runtime, retrieval, model discovery, release, and fine-tune support replies.",
      zh: "内置的项目语境 SFT 示例，覆盖对比、评测、运行时、检索、模型发现、发布和微调状态回复。",
      "zh-TW": "內置的專案語境 SFT 示例，覆蓋對比、評測、執行階段、檢索、模型發現、發佈和微調狀態回復。",
      ko: "비교, 평가, 검색, 모델 탐색, 게시, 미세 조정 상태에 관한 내장 SFT 데이터입니다.",
      ja: "比較、評価、検索、モデル検出、公開、微調整の状態に関する内蔵 SFT データです。",
    },
    bestFor: {
      en: "Practice local LoRA on a 0.8B or 4B model with enough rows for hundreds of steps.",
      zh: "适合用 0.8B 或 4B 本地模型练习 LoRA，样本量足够支撑数百步训练。",
      "zh-TW": "適合用 0.8B 或 4B 本機模型練習 LoRA，樣本量足夠支撐數百步訓練。",
      ko: "0.8B 또는 4B 모델로 LoRA 연습",
      ja: "0.8B または 4B モデルでの LoRA 練習。",
    },
    source: "Bundled",
    sourceUrl: "https://github.com/ChrisChen667788/Your-First-LLM-Studio/blob/main/data/fine-tune/first-llm-studio-starter-384.jsonl",
    docsUrl: "https://github.com/ChrisChen667788/Your-First-LLM-Studio/blob/main/docs/fine-tune-dataset-presets.md",
    localPath: "data/fine-tune/first-llm-studio-starter-384.jsonl",
    format: "instruction-jsonl",
    upstreamQuery:
      "first llm studio local agent compare benchmark fine tune starter",
    sampleCount: 384,
    bootstrapRows: 384,
    recommendedSamples: 384,
    recommendedEpochs: 12,
    recommendedSteps: {
      en: "About 1k optimizer steps with batch 4, grad accumulation 1, and 10% validation split.",
      zh: "批大小 4、梯度累积 1、10% 验证集时，约 1k 个优化步。",
      "zh-TW": "批次大小 4、梯度累積 1、10% 驗證集時，約 1k 個優化步。",
      ko: "배치 4, 그래디언트 누적 1, 검증 10%로 약 1,000스텝",
      ja: "バッチ 4、勾配累積 1、検証 10% で約 1,000 ステップ。",
    },
    difficulty: {
      en: "Beginner default",
      zh: "新手默认",
      "zh-TW": "新手預設",
      ko: "입문",
      ja: "入門",
    },
    license: "Project sample data",
    recipeNotes: {
      en: "Default local starter: use this before pulling large public datasets. It teaches product-specific answer style and avoids brittle community formats.",
      zh: "默认本地示例：先用它体验，再拉大型公开数据集。它训练项目特定回复风格，并规避社区数据格式不稳定问题。",
      "zh-TW": "預設本機示例：先用它體驗，再拉大型公開資料集。它訓練專案特定回復風格，並規避社群資料格式不穩定問題。",
      ko: "외부 데이터 전에 내장 데이터로 제품별 응답을 연습하세요.",
      ja: "外部データの前に内蔵データで製品固有の応答を試します。",
    },
  },
  {
    id: "alpaca-cleaned-52k",
    label: {
      en: "Alpaca cleaned 52K",
      zh: "Alpaca cleaned 52K",
      "zh-TW": "Alpaca cleaned 52K",
      ko: "Alpaca cleaned 52K",
      ja: "Alpaca cleaned 52K",
    },
    description: {
      en: "Classic instruction/output SFT data with broad task coverage and a simple schema that is easy to sample down locally.",
      zh: "经典 instruction/output SFT 数据，任务覆盖广、结构简单，适合本地抽样后训练。",
      "zh-TW": "經典 instruction/output SFT 資料，任務覆蓋廣、結構簡單，適合本機抽樣後訓練。",
      ko: "다양한 지시문과 답변을 포함한 SFT 데이터입니다.",
      ja: "幅広い指示と回答のペアを含む SFT データです。",
    },
    bestFor: {
      en: "General instruction following baselines and first external dataset imports.",
      zh: "适合通用指令跟随基线，以及第一次导入外部数据集。",
      "zh-TW": "適合通用指令跟隨基線，以及第一次匯入外部資料集。",
      ko: "지시 이행 기본 성능 확인, 외부 데이터 첫 가져오기",
      ja: "指示への対応力の基準測定、初めての外部データ読み込み。",
    },
    source: "Hugging Face",
    sourceUrl: "https://huggingface.co/datasets/yahma/alpaca-cleaned",
    docsUrl: "https://github.com/tatsu-lab/stanford_alpaca",
    paperUrl: "https://crfm.stanford.edu/2023/03/13/alpaca.html",
    localPath: "data/fine-tune/community/alpaca-cleaned-sample.jsonl",
    format: "instruction-jsonl",
    upstreamQuery: "yahma alpaca-cleaned instruction output",
    sampleCount: 51800,
    bootstrapRows: 192,
    recommendedSamples: 1000,
    recommendedEpochs: 4,
    recommendedSteps: {
      en: "Sample 1k to 2k rows first; 4 epochs is usually enough for a local smoke adapter.",
      zh: "先抽样 1k 到 2k 行；本地基础测试适配器通常 4 个轮足够。",
      "zh-TW": "先抽樣 1k 到 2k 行；本機基礎測試轉接器通常 4 個輪足夠。",
      ko: "먼저 1,000~2,000행 추출. 기본 테스트는 4에포크 권장",
      ja: "まず 1,000～2,000 行を抽出。簡易テストは 4 エポックが目安です。",
    },
    difficulty: {
      en: "Beginner external",
      zh: "新手外部集",
      "zh-TW": "新手外部集",
      ko: "외부 데이터 입문",
      ja: "外部データ入門",
    },
    license: "CC BY 4.0, verify upstream before commercial use",
    recipeNotes: {
      en: "Use an extracted local sample before training. Keep validation split enabled because Alpaca-style rows are broad and mixed.",
      zh: "训练前先抽成本地小样本。因为 Alpaca 风格任务较杂，建议保留验证集。",
      "zh-TW": "訓練前先抽成本機小樣本。因為 Alpaca 風格任務較雜，建議保留驗證集。",
      ko: "과제가 다양하므로 샘플을 추출하고 검증 데이터를 남겨 두세요.",
      ja: "多様なタスクがあるため、サンプルを抽出し検証データを残します。",
    },
  },
  {
    id: "belle-cn-instruction",
    label: {
      en: "BELLE Chinese instruction",
      zh: "BELLE 中文指令集",
      "zh-TW": "BELLE 中文指令集",
      ko: "BELLE 중국어 지시문",
      ja: "BELLE 中国語指示",
    },
    description: {
      en: "Large Chinese instruction-tuning family from BELLE, better aligned with Chinese UI copy and assistant replies.",
      zh: "BELLE 系列中文指令微调数据，更贴近中文 UI、助手回复和新手解释场景。",
      "zh-TW": "BELLE 系列中文指令微調資料，更貼近中文 UI、助手回復和新手解釋場景。",
      ko: "중국어 화면, 응답, 초보자 설명에 적합한 지시문 데이터입니다.",
      ja: "中国語の画面操作、応答、初心者向け説明に適した指示データです。",
    },
    bestFor: {
      en: "Chinese assistant tone, beginner explanations, and local product-support adapters.",
      zh: "适合中文助手语气、新手解释和本地产品支持类适配器。",
      "zh-TW": "適合中文助手語氣、新手解釋和本機產品支援類轉接器。",
      ko: "중국어 도우미 말투, 입문 안내, 제품 지원",
      ja: "中国語アシスタントの口調、入門ガイド、製品サポート。",
    },
    source: "Hugging Face",
    sourceUrl: "https://huggingface.co/datasets/BelleGroup/train_1M_CN",
    docsUrl: "https://github.com/LianjiaTech/BELLE",
    localPath: "data/fine-tune/community/belle-cn-sample.jsonl",
    format: "instruction-jsonl",
    upstreamQuery: "BelleGroup train_1M_CN Chinese instruction tuning",
    sampleCount: 917000,
    bootstrapRows: 192,
    recommendedSamples: 2000,
    recommendedEpochs: 3,
    recommendedSteps: {
      en: "Sample 1k to 3k rows for local runs; use lower epochs because the source is large and repetitive.",
      zh: "本地先抽样 1k 到 3k 行；源数据较大且可能重复，轮不宜过高。",
      "zh-TW": "本機先抽樣 1k 到 3k 行；源資料較大且可能重復，輪不宜過高。",
      ko: "먼저 1,000~3,000행. 중복에 대비해 에포크 수 제한",
      ja: "まず 1,000～3,000 行。重複に備えエポック数を抑えます。",
    },
    difficulty: {
      en: "Chinese beginner",
      zh: "中文新手",
      "zh-TW": "中文新手",
      ko: "중국어 입문",
      ja: "中国語入門",
    },
    license: "GPL-3.0, verify upstream terms",
    recipeNotes: {
      en: "Good next step after the bundled starter when the user wants stronger Chinese instruction behavior.",
      zh: "当用户想增强中文指令跟随能力时，这是内置示例之后的合适升级。",
      "zh-TW": "當用戶想增強中文指令跟隨能力時，這是內置示例之後的合適升級。",
      ko: "내장 데이터 다음 단계로 중국어 지시 이행 능력을 높입니다.",
      ja: "内蔵データの次に中国語の指示に従う能力を強化します。",
    },
  },
  {
    id: "ultrachat-200k",
    label: {
      en: "UltraChat 200K",
      zh: "UltraChat 200K",
      "zh-TW": "UltraChat 200K",
      ko: "UltraChat 200K",
      ja: "UltraChat 200K",
    },
    description: {
      en: "High-coverage chat data for multi-turn assistant style; useful after the basic instruction path is working.",
      zh: "覆盖面更广的多轮对话数据，适合在基础指令路径跑通后增强聊天风格。",
      "zh-TW": "覆蓋面更廣的多輪對話資料，適合在基礎指令路徑跑通後增強聊天風格。",
      ko: "다양한 다중 대화 데이터로 자연스러운 대화를 학습합니다.",
      ja: "幅広い複数ターンの会話データで、自然な対話を学習します。",
    },
    bestFor: {
      en: "Conversation quality, long-form answers, and assistant tone comparisons.",
      zh: "适合对话质量、长文回答和助手语气对比。",
      "zh-TW": "適合對話品質、長文回答和助手語氣對比。",
      ko: "대화 품질, 긴 답변, 말투 비교",
      ja: "会話の質、長文の回答、口調の比較。",
    },
    source: "Hugging Face",
    sourceUrl: "https://huggingface.co/datasets/HuggingFaceH4/ultrachat_200k",
    docsUrl: "https://huggingface.co/datasets/HuggingFaceH4/ultrachat_200k",
    localPath: "data/fine-tune/community/ultrachat-200k-sample.jsonl",
    format: "chat-jsonl",
    upstreamQuery: "HuggingFaceH4 ultrachat_200k chat sft",
    sampleCount: 208000,
    bootstrapRows: 160,
    recommendedSamples: 1000,
    recommendedEpochs: 2,
    recommendedSteps: {
      en: "Start with 500 to 1k conversations; keep epochs low to avoid overfitting generic chat style.",
      zh: "先抽 500 到 1k 条对话；轮保持较低，避免过拟合泛化聊天风格。",
      "zh-TW": "先抽 500 到 1k 條對話；輪保持較低，避免過擬合泛化聊天風格。",
      ko: "먼저 대화 500~1,000개. 과적합 방지를 위해 에포크 수 제한",
      ja: "まず 500～1,000 件の会話。過学習を防ぐためエポック数を抑えます。",
    },
    difficulty: {
      en: "Intermediate chat",
      zh: "进阶对话",
      "zh-TW": "進階對話",
      ko: "대화 고급",
      ja: "会話応用",
    },
    license: "MIT, verify card before redistribution",
    recipeNotes: {
      en: "Use when the adapter should sound more conversational than the project-specific starter.",
      zh: "当适配器需要比项目示例更偏自然对话时使用。",
      "zh-TW": "當轉接器需要比專案示例更偏自然對話時使用。",
      ko: "내장 데이터보다 자연스러운 대화가 필요할 때 사용하세요.",
      ja: "内蔵データより自然な会話を目指す場合に使います。",
    },
  },
  {
    id: "openhermes-2-5-chat",
    label: {
      en: "OpenHermes 2.5 chat starter",
      zh: "OpenHermes 2.5 对话示例",
      "zh-TW": "OpenHermes 2.5 對話示例",
      ko: "OpenHermes 2.5 대화 입문",
      ja: "OpenHermes 2.5 会話入門",
    },
    description: {
      en: "A chat-style preset inspired by OpenHermes 2.5 formats, useful for longer multi-turn assistant warmups.",
      zh: "参考 OpenHermes 2.5 格式的对话示例，适合更长轮次的多轮助手热身。",
      "zh-TW": "參考 OpenHermes 2.5 格式的對話示例，適合更長輪次的多輪助手熱身。",
      ko: "OpenHermes 2.5 형식의 다중 대화 데이터입니다.",
      ja: "OpenHermes 2.5 形式の複数ターンの会話データです。",
    },
    bestFor: {
      en: "Beginner-friendly chat SFT after the bundled project starter is stable.",
      zh: "内置项目示例跑稳后，用作新手友好的聊天 SFT 升级。",
      "zh-TW": "內置專案示例跑穩後，用作新手友好的聊天 SFT 升級。",
      ko: "내장 데이터 다음 단계의 대화 SFT",
      ja: "内蔵データの次に試す会話 SFT。",
    },
    source: "Hugging Face",
    sourceUrl: "https://huggingface.co/datasets/teknium/OpenHermes-2.5",
    docsUrl: "https://huggingface.co/datasets/teknium/OpenHermes-2.5",
    localPath: "data/fine-tune/community/openhermes-2-5-chat-sample.jsonl",
    format: "chat-jsonl",
    upstreamQuery: "teknium OpenHermes 2.5 chat messages",
    sampleCount: 1000000,
    bootstrapRows: 192,
    recommendedSamples: 1500,
    recommendedEpochs: 3,
    recommendedSteps: {
      en: "Start from the bundled 192-row slice, then sample 1k-2k upstream rows once conversion is verified.",
      zh: "先用内置 192 行切片，转换验证通过后再抽 1k-2k 条上游样本。",
      "zh-TW": "先用內置 192 行切片，轉換驗證通過後再抽 1k-2k 條上游樣本。",
      ko: "내장 192행으로 변환을 확인한 뒤 1,000~2,000개 추출",
      ja: "内蔵 192 行で変換を確認後、1,000～2,000 件を抽出します。",
    },
    difficulty: {
      en: "Chat upgrade",
      zh: "对话升级",
      "zh-TW": "對話升級",
      ko: "대화 확장",
      ja: "会話拡張",
    },
    license: "Dataset card terms, verify upstream before redistribution",
    recipeNotes: {
      en: "Good for longer chat behavior runs; keep validation split on and compare against the base adapter.",
      zh: "适合更长轮次的对话行为训练；保留验证集，并与原始适配器做对比。",
      "zh-TW": "適合更長輪次的對話行為訓練；保留驗證集，並與原始轉接器做對比。",
      ko: "긴 대화 학습에 사용합니다. 검증 데이터를 남겨 기존 어댑터와 비교하세요.",
      ja: "長い対話の学習に使います。検証データを残し、元のアダプターと比較します。",
    },
  },
  {
    id: "openassistant-oasst1",
    label: {
      en: "OpenAssistant OASST1 starter",
      zh: "OpenAssistant OASST1 示例",
      "zh-TW": "OpenAssistant OASST1 示例",
      ko: "OpenAssistant OASST1 입문",
      ja: "OpenAssistant OASST1 入門",
    },
    description: {
      en: "Conversation-tree assistant data with a robust local slice using community-style `conversations` rows.",
      zh: "对话树助手数据，本地切片使用社区常见的 `conversations` 行格式来验证自动转换。",
      "zh-TW": "對話樹助手資料，本機切片使用社群常見的 `conversations` 行格式來驗證自動轉換。",
      ko: "대화 트리로 conversations 형식 자동 변환을 확인합니다.",
      ja: "会話ツリーを使い、conversations 形式の自動変換を確かめます。",
    },
    bestFor: {
      en: "Testing community chat conversion and longer assistant-style fine-tune runs.",
      zh: "适合测试社区对话数据转换，并跑更长的助手风格微调。",
      "zh-TW": "適合測試社群對話資料轉換，並跑更長的助手風格微調。",
      ko: "대화 데이터 변환 및 응답 방식 학습",
      ja: "会話データの変換と応答スタイルの学習。",
    },
    source: "Hugging Face",
    sourceUrl: "https://huggingface.co/datasets/OpenAssistant/oasst1",
    docsUrl: "https://open-assistant.io/",
    localPath: "data/fine-tune/community/openassistant-oasst1-sample.jsonl",
    format: "chat-jsonl",
    upstreamQuery: "OpenAssistant oasst1 conversations assistant dataset",
    sampleCount: 84000,
    bootstrapRows: 192,
    recommendedSamples: 1200,
    recommendedEpochs: 3,
    recommendedSteps: {
      en: "Use the local slice first to confirm conversation conversion, then import a filtered 1k+ sample.",
      zh: "先用本地切片确认 conversations 转换，再导入过滤后的 1k+ 样本。",
      "zh-TW": "先用本機切片確認 conversations 轉換，再匯入過濾後的 1k+ 樣本。",
      ko: "로컬에서 변환을 확인한 뒤 선별한 샘플 1,000개 이상 가져오기",
      ja: "手元のデータで変換を確認後、選別した 1,000 件以上を読み込みます。",
    },
    difficulty: {
      en: "Community conversion",
      zh: "社区转换",
      "zh-TW": "社群轉換",
      ko: "데이터 변환",
      ja: "データ変換",
    },
    license: "Apache-2.0, verify dataset card",
    recipeNotes: {
      en: "Useful for validating the automatic converter because upstream rows often differ from simple messages JSONL.",
      zh: "适合验证自动转换器，因为上游行格式通常不只是简单 messages JSONL。",
      "zh-TW": "適合驗證自動轉換器，因為上游行格式通常不只是簡單 messages JSONL。",
      ko: "일반 messages 외의 형식에서 변환을 확인하세요.",
      ja: "通常の messages 以外の形式で変換を確かめます。",
    },
  },
  {
    id: "code-alpaca-20k",
    label: {
      en: "Code Alpaca 20K starter",
      zh: "Code Alpaca 20K 示例",
      "zh-TW": "Code Alpaca 20K 示例",
      ko: "Code Alpaca 20K 입문",
      ja: "Code Alpaca 20K 入門",
    },
    description: {
      en: "Instruction-style code tasks for a small coding adapter baseline before using larger code datasets.",
      zh: "代码任务指令集，适合作为更大代码数据集之前的小型代码适配器基线。",
      "zh-TW": "代碼任務指令集，適合作為更大代碼資料集之前的小型代碼轉接器基線。",
      ko: "대규모 데이터 전에 시도할 코드 지시문 데이터입니다.",
      ja: "大規模データの前に試すコード用指示データです。",
    },
    bestFor: {
      en: "Code explanation, small patches, and coding benchmark smoke runs.",
      zh: "适合代码解释、小补丁和代码评测冒烟。",
      "zh-TW": "適合代碼解釋、小補丁和代碼評測冒煙。",
      ko: "코드 설명, 작은 수정, 기본 평가",
      ja: "コードの説明、小規模な修正、簡易評価。",
    },
    source: "GitHub",
    sourceUrl: "https://github.com/sahil280114/codealpaca",
    docsUrl: "https://github.com/sahil280114/codealpaca",
    localPath: "data/fine-tune/community/code-alpaca-20k-sample.jsonl",
    format: "instruction-jsonl",
    upstreamQuery: "code alpaca 20k instruction code dataset GitHub",
    sampleCount: 20000,
    bootstrapRows: 192,
    recommendedSamples: 1000,
    recommendedEpochs: 4,
    recommendedSteps: {
      en: "Start with 1k rows for local coding adapters, then benchmark code review and patch tasks.",
      zh: "本地代码适配器先从 1k 行开始，再跑代码审阅和补丁任务评测。",
      "zh-TW": "本機代碼轉接器先從 1k 行開始，再跑代碼審閱和補丁任務評測。",
      ko: "먼저 1,000행. 이후 코드 검토 및 수정 과제로 평가",
      ja: "まず 1,000 行。次にレビューと修正のタスクで評価します。",
    },
    difficulty: {
      en: "Coding beginner",
      zh: "代码新手",
      "zh-TW": "代碼新手",
      ko: "코딩 입문",
      ja: "コード入門",
    },
    license: "MIT, verify upstream repository",
    recipeNotes: {
      en: "Pair it with compare lanes that ask for concrete code edits rather than generic explanations.",
      zh: "建议配合要求具体代码修改的对比，而不是只看泛泛解释。",
      "zh-TW": "建議配合要求具體代碼修改的對比，而不是只看泛泛解釋。",
      ko: "설명뿐 아니라 실제 코드 수정 과제로도 비교하세요.",
      ja: "説明だけでなく具体的な修正タスクでも比較してください。",
    },
  },
  {
    id: "magicoder-oss-instruct-75k",
    label: {
      en: "Magicoder OSS-Instruct 75K",
      zh: "Magicoder 代码指令 75K",
      "zh-TW": "Magicoder 代碼指令 75K",
      ko: "Magicoder 코드 지시문 75K",
      ja: "Magicoder コード指示 75K",
    },
    description: {
      en: "Code-focused instruction data generated from open-source code contexts, useful for coding assistant adapters.",
      zh: "面向开源代码上下文生成的代码指令数据，适合编码助手适配器。",
      "zh-TW": "面向開源代碼上下文生成的代碼指令資料，適合編碼助手轉接器。",
      ko: "공개 코드 맥락에서 생성한 코딩 도우미용 지시문입니다.",
      ja: "公開コードの文脈から生成したコード支援用の指示データです。",
    },
    bestFor: {
      en: "Code review, patch explanation, and coding workflow compare lanes.",
      zh: "适合代码审阅、补丁解释和编码工作流对比。",
      "zh-TW": "適合代碼審閱、補丁解釋和編碼工作流對比。",
      ko: "코드 검토, 수정 설명, 개발 작업 비교",
      ja: "レビュー、修正の説明、開発作業の比較。",
    },
    source: "Hugging Face",
    sourceUrl:
      "https://huggingface.co/datasets/ise-uiuc/Magicoder-OSS-Instruct-75K",
    docsUrl: "https://github.com/ise-uiuc/magicoder",
    paperUrl: "https://arxiv.org/abs/2312.02120",
    localPath: "data/fine-tune/community/magicoder-oss-instruct-sample.jsonl",
    format: "instruction-jsonl",
    upstreamQuery: "Magicoder OSS-Instruct 75K code instruction dataset",
    sampleCount: 75000,
    bootstrapRows: 192,
    recommendedSamples: 1500,
    recommendedEpochs: 3,
    recommendedSteps: {
      en: "Sample 1k to 2k rows for local coding adapters; combine with project-specific review rows.",
      zh: "本地代码适配器先抽 1k 到 2k 行；建议和项目内代码审阅样本混合。",
      "zh-TW": "本機代碼轉接器先抽 1k 到 2k 行；建議和專案內代碼審閱樣本混合。",
      ko: "먼저 1,000~2,000행. 프로젝트 코드 검토 예제와 혼합",
      ja: "まず 1,000～2,000 行。プロジェクトのレビュー例と混ぜます。",
    },
    difficulty: {
      en: "Coding adapter",
      zh: "代码适配器",
      "zh-TW": "代碼轉接器",
      ko: "코드 특화",
      ja: "コード特化",
    },
    license: "MIT, verify dataset card",
    recipeNotes: {
      en: "Use for coding-specific adapters, not as the first general assistant dataset.",
      zh: "适合代码专项适配器，不建议作为第一个通用助手数据集。",
      "zh-TW": "適合代碼專項轉接器，不建議作為第一個通用助手資料集。",
      ko: "코드 전용입니다. 첫 범용 도우미 학습에는 권장하지 않습니다.",
      ja: "コード特化用です。初めての汎用アシスタント学習には向きません。",
    },
  },
  {
    id: "xlam-function-calling-60k",
    label: {
      en: "xLAM function calling 60K",
      zh: "xLAM 函数调用 60K",
      "zh-TW": "xLAM 函數調用 60K",
      ko: "xLAM 함수 호출 60K",
      ja: "xLAM 関数呼び出し 60K",
    },
    description: {
      en: "Function-calling data for tool selection and JSON argument generation; useful once basic LoRA runs are stable.",
      zh: "函数调用数据，训练工具选择和 JSON 参数生成；适合基础 LoRA 跑稳后使用。",
      "zh-TW": "函數調用資料，訓練工具選擇和 JSON 參數生成；適合基礎 LoRA 跑穩後使用。",
      ko: "도구 선택과 JSON 인수 생성을 학습합니다. 기본 LoRA 학습 후 사용하세요.",
      ja: "ツール選択と JSON 引数の生成を学習します。基本の LoRA 学習後に使います。",
    },
    bestFor: {
      en: "Tool-first lanes, OpenAI-compatible provider behavior, and structured tool output checks.",
      zh: "适合工具优先、兼容 OpenAI 的服务商行为和结构化工具输出检查。",
      "zh-TW": "適合工具優先、兼容 OpenAI 的服務商行為和結構化工具輸出檢查。",
      ko: "도구 선택, OpenAI 호환 동작, 구조화 출력 확인",
      ja: "ツール選択、OpenAI 互換動作、構造化出力の確認。",
    },
    source: "Hugging Face",
    sourceUrl:
      "https://huggingface.co/datasets/Salesforce/xlam-function-calling-60k",
    docsUrl: "https://www.salesforceairesearch.com/opensource/xlam",
    paperUrl: "https://arxiv.org/abs/2406.18518",
    localPath: "data/fine-tune/community/xlam-function-calling-sample.jsonl",
    format: "chat-jsonl",
    upstreamQuery: "Salesforce xLAM function calling 60k tool use dataset",
    sampleCount: 60000,
    bootstrapRows: 160,
    recommendedSamples: 1000,
    recommendedEpochs: 3,
    recommendedSteps: {
      en: "Convert a small slice into the project's tool schema first; do not train directly before validating JSON fields.",
      zh: "先把小样本转换成项目工具结构；校验 JSON 字段前不要直接训练。",
      "zh-TW": "先把小樣本轉換成專案工具結構；驗證 JSON 字段前不要直接訓練。",
      ko: "소량 변환 후 JSON 필드를 검증한 뒤 학습",
      ja: "少量を変換し、JSON フィールドを検証してから学習します。",
    },
    difficulty: {
      en: "Advanced tool use",
      zh: "进阶工具调用",
      "zh-TW": "進階工具調用",
      ko: "도구 호출 고급",
      ja: "ツール応用",
    },
    license: "CC BY 4.0, gated terms require acceptance",
    recipeNotes: {
      en: "Use only after tool schema conversion. Best paired with compare lanes that check function-call structure.",
      zh: "必须先做工具结构转换；最好配合检查函数调用结构的对比。",
      "zh-TW": "必須先做工具結構轉換；最好配合檢查函數調用結構的對比。",
      ko: "도구 형식을 변환하고 함수 호출 구조를 비교하세요.",
      ja: "ツールの形式を変換し、関数呼び出しの構造を比較してください。",
    },
  },
  {
    id: "coig-modelscope-cn",
    label: {
      en: "COIG Chinese instruction catalog",
      zh: "COIG 中文指令目录",
      "zh-TW": "COIG 中文指令目錄",
      ko: "COIG 중국어 지시문 목록",
      ja: "COIG 中国語指示一覧",
    },
    description: {
      en: "Chinese open instruction datasets are useful discovery sources on ModelScope, especially for domestic mirrors and Chinese tasks.",
      zh: "中文开源指令数据适合作为魔搭社区发现源，尤其方便国内镜像和中文任务。",
      "zh-TW": "中文開源指令資料適合作為魔搭社群發現源，尤其方便國內鏡像和中文任務。",
      ko: "ModelScope에서 중국어 지시문 데이터를 찾기 위한 목록입니다.",
      ja: "ModelScope で中国語タスクの指示データを探すための一覧です。",
    },
    bestFor: {
      en: "Finding Chinese SFT candidates and keeping scheduled upstream refresh checks useful.",
      zh: "适合发现中文 SFT 候选，并让定期上游检查更有价值。",
      "zh-TW": "適合發現中文 SFT 候選，並讓定期上游檢查更有價值。",
      ko: "중국어 SFT 후보 검색 및 정기 확인",
      ja: "中国語 SFT 候補の検索と定期確認。",
    },
    source: "ModelScope",
    sourceUrl:
      "https://www.modelscope.cn/datasets?name=COIG%20instruction%20tuning",
    docsUrl: "https://github.com/BAAI-Zlab/COIG",
    paperUrl: "https://arxiv.org/abs/2304.07987",
    localPath: "data/fine-tune/community/coig-cn-sample.jsonl",
    format: "instruction-jsonl",
    upstreamQuery: "COIG Chinese instruction tuning ModelScope",
    sampleCount: 190000,
    bootstrapRows: 192,
    recommendedSamples: 1500,
    recommendedEpochs: 3,
    recommendedSteps: {
      en: "Use as a discovery preset first; import a validated slice before local training.",
      zh: "先作为发现预设使用；训练前导入并校验一个本地切片。",
      "zh-TW": "先作為發現預設使用；訓練前匯入並驗證一個本機切片。",
      ko: "검색 후 일부를 가져와 학습 전에 검증",
      ja: "検索後に少量を読み込み、学習前に検証します。",
    },
    difficulty: {
      en: "Chinese discovery",
      zh: "中文发现源",
      "zh-TW": "中文發現源",
      ko: "중국어 데이터 검색",
      ja: "中国語データ探索",
    },
    license: "Research/community use, verify upstream terms",
    recipeNotes: {
      en: "Useful for scheduled community discovery; convert and deduplicate before using it as the active dataset.",
      zh: "适合定期社区发现；作为训练集前需要转换、去重并抽样。",
      "zh-TW": "適合定期社群發現；作為訓練集前需要轉換、去重並抽樣。",
      ko: "정기 검색에 사용합니다. 학습 전 변환, 중복 제거, 샘플 추출을 진행하세요.",
      ja: "定期検索に使います。学習前に変換、重複除去、抽出を行います。",
    },
  },
];

type Language = string | boolean;

function presetLocale(locale: Language) {
  return typeof locale === "string" ? normalizeLocale(locale) : locale ? "en" : "zh-CN";
}

function presetCopy(copy: CommunityDatasetPreset["label"], locale: Language) {
  const lang = presetLocale(locale);
  return lang === "zh-CN" ? copy.zh : copy[lang];
}

export function getCommunityPresetLabel(
  preset: CommunityDatasetPreset,
  locale: Language,
) {
  return presetCopy(preset.label, locale);
}

export function getCommunityPresetDescription(
  preset: CommunityDatasetPreset,
  locale: Language,
) {
  return presetCopy(preset.description, locale);
}

export function getCommunityPresetBestFor(
  preset: CommunityDatasetPreset,
  locale: Language,
) {
  return presetCopy(preset.bestFor, locale);
}

export function getCommunityPresetRecommendedSteps(
  preset: CommunityDatasetPreset,
  locale: Language,
) {
  return presetCopy(preset.recommendedSteps, locale);
}

export function getCommunityPresetDifficulty(
  preset: CommunityDatasetPreset,
  locale: Language,
) {
  return presetCopy(preset.difficulty, locale);
}

export function getCommunityPresetRecipeNotes(
  preset: CommunityDatasetPreset,
  locale: Language,
) {
  return presetCopy(preset.recipeNotes, locale);
}

export function getCommunityPresetLicenseRiskLevel(
  preset: CommunityDatasetPreset,
): AgentFineTuneDatasetQuality["licenseRisk"] {
  const license = preset.license.toLowerCase();
  if (
    license.includes("gpl") ||
    license.includes("gated") ||
    license.includes("non-commercial") ||
    license.includes("nc")
  ) {
    return "high";
  }
  if (license.includes("verify") || license.includes("terms")) {
    return "medium";
  }
  if (license.includes("project sample") || license.includes("cc by")) {
    return "low";
  }
  return "unknown";
}

export function getCommunityPresetLicenseRiskLabel(
  preset: CommunityDatasetPreset,
  locale: Language,
) {
  return getFineTuneLicenseRiskLabel(getCommunityPresetLicenseRiskLevel(preset), locale);
}

export function getCommunityPresetModelFit(preset: CommunityDatasetPreset, locale: Language) {
  const t = trainingText(presetLocale(locale));
  if (preset.recommendedSamples <= 1000) {
    return t("建议 0.8B–4B", "0.8B–4B suggested", "建議 0.8B–4B", "0.8B–4B 권장", "0.8B～4B 推奨");
  }
  if (preset.recommendedSamples <= 2000) {
    return t("更适合 4B", "4B preferred", "較適合 4B", "4B 권장", "4B 推奨");
  }
  return t("4B+ 谨慎", "4B+ cautious", "4B+ 謹慎", "4B 이상 주의", "4B 以上は要注意");
}

export function getFineTuneLicenseRiskLabel(
  risk: AgentFineTuneDatasetQuality["licenseRisk"] | undefined,
  locale: Language,
) {
  const t = trainingText(presetLocale(locale));
  switch (risk) {
    case "low":
      return t("较低", "Low", "較低", "낮음", "低");
    case "medium":
      return t("中等", "Medium", "中等", "보통", "中");
    case "high":
      return t("需复核", "Review required", "需複核", "검토 필요", "要確認");
    default:
      return t("未知", "Unknown", "未知", "알 수 없음", "不明");
  }
}

export function buildCommunityPresetDatasetQuality(
  preset: CommunityDatasetPreset,
  isEnglish: boolean,
): AgentFineTuneDatasetQuality {
  const licenseRisk = getCommunityPresetLicenseRiskLevel(preset);
  const score = Math.max(
    0,
    Math.min(
      100,
      96 -
        (preset.source === "Bundled" ? 0 : 6) -
        (preset.bootstrapRows < 128 ? 10 : 0) -
        (preset.bootstrapRows < preset.recommendedSamples ? 4 : 0) -
        (licenseRisk === "high"
          ? 18
          : licenseRisk === "medium"
            ? 8
            : licenseRisk === "unknown"
              ? 5
              : 0),
    ),
  );
  const recommendedRange =
    preset.recommendedSamples <= 400
      ? { min: 200, max: 800 }
      : preset.recommendedSamples <= 1000
        ? { min: 600, max: 1200 }
        : preset.recommendedSamples <= 2500
          ? { min: 1000, max: 3000 }
          : { min: 1500, max: 5000 };

  return {
    score,
    licenseRisk,
    downloadedRows: preset.sampleCount,
    convertedRows: preset.bootstrapRows,
    sampledRows: preset.recommendedSamples,
    duplicateRows: 0,
    skippedRows: Math.max(0, preset.sampleCount - preset.bootstrapRows),
    piiRiskRows: 0,
    schemaConversion:
      preset.format === "chat-jsonl"
        ? "preset rows kept as messages[] chat JSONL"
        : "preset rows kept as instruction/input/output JSONL",
    recommendedSteps: {
      ...recommendedRange,
      label: getCommunityPresetRecommendedSteps(preset, isEnglish),
    },
  };
}

export function buildCommunityPresetDatasetSaveMetadata(
  preset: CommunityDatasetPreset,
  isEnglish: boolean,
): PresetDatasetSaveMetadata {
  const quality = buildCommunityPresetDatasetQuality(preset, isEnglish);
  const qualityWarnings = [
    "Preset source: " + preset.source + ". Verify upstream license before redistribution.",
    "Recommended training window: " +
      (quality.recommendedSteps?.label || preset.recommendedSteps.en) +
      ".",
    quality.licenseRisk !== "low"
      ? "License risk is " +
        quality.licenseRisk +
        "; review upstream terms before publishing adapters."
      : undefined,
  ].filter((item): item is string => Boolean(item));

  return {
    sourceType:
      preset.source === "Bundled" ? "bundled-preset" : "community-preset",
    sourceUrl: preset.sourceUrl,
    sourceLabel:
      preset.source + " · " + getCommunityPresetLabel(preset, isEnglish),
    license: preset.license,
    quality,
    qualityWarnings,
  };
}

type BuildDatasetCandidateImportPlanOptions = {
  dataset: AgentFineTuneDataset;
  candidate: AgentFineTuneUpstreamDatasetCandidate;
  isEnglish: boolean;
  formatDateTime: (value?: string) => string;
  formatSampleCount: (value?: number | null) => string;
};

export function buildDatasetCandidateImportPlan({
  dataset,
  candidate,
  isEnglish,
  formatDateTime,
  formatSampleCount,
}: BuildDatasetCandidateImportPlanOptions) {
  const slug = normalizeFineTuneSlug(candidate.source + "-" + candidate.repoId);
  const outputPath =
    "data/fine-tune/community/" +
    (slug || "community-dataset") +
    "-sample.jsonl";
  const format = dataset.format || "instruction-jsonl";
  if (isEnglish) {
    return [
      "# Fine-tune Dataset Import Plan",
      "",
      "- Active dataset registry: " + dataset.label,
      "- Candidate source: " + candidate.source,
      "- Repository: " + candidate.repoId,
      "- Source page: " + candidate.repoUrl,
      candidate.docsUrl ? "- Docs: " + candidate.docsUrl : undefined,
      candidate.paperUrl ? "- Paper: " + candidate.paperUrl : undefined,
      "- Upstream rows: " + formatSampleCount(candidate.sampleCount),
      "- Last updated: " + formatDateTime(candidate.updatedAt),
      "- Target local file: " + outputPath,
      "- Target format: " + format,
      "",
      "## Required steps before training",
      "1. Download or export a small starter slice first. Keep 128-512 rows for smoke tests and 1k-5k rows for longer local LoRA runs.",
      "2. Convert rows to " + format + ". Keep one instruction/response or messages array per line.",
      "3. Remove duplicate prompts, empty answers, license-incompatible rows, and rows that expose secrets or private data.",
      "4. Run dataset validation in First LLM Studio and save the dataset only after warnings are reviewed.",
      "5. Start with batch size 1-4, validation split 10%, and save checkpoints every 100-200 steps for long runs.",
    ].filter(Boolean).join("\n");
  }
  return [
    "# 微调数据集导入计划",
    "",
    "- 当前数据集注册项：" + dataset.label,
    "- 候选来源：" + candidate.source,
    "- 仓库：" + candidate.repoId,
    "- 来源页：" + candidate.repoUrl,
    candidate.docsUrl ? "- 说明页：" + candidate.docsUrl : undefined,
    candidate.paperUrl ? "- 论文：" + candidate.paperUrl : undefined,
    "- 上游样本：" + formatSampleCount(candidate.sampleCount),
    "- 更新时间：" + formatDateTime(candidate.updatedAt),
    "- 建议落地文件：" + outputPath,
    "- 目标格式：" + format,
    "",
    "## 训练前必须完成",
    "1. 先下载或导出小样本切片；smoke 建议 128-512 条，数百到上千步本地 LoRA 建议 1k-5k 条。",
    "2. 转换为 " + format + "；每行保留一条 instruction/output 或 messages 数组。",
    "3. 去掉重复 prompt、空回复、许可证不兼容样本，以及任何密钥、隐私或个人数据。",
    "4. 回到 First LLM Studio 跑数据集校验，确认 warning 后再保存。",
    "5. 长轮次训练先用 batch size 1-4、验证集 10%，并每 100-200 step 保存 checkpoint。",
  ].filter(Boolean).join("\n");
}
