import type { AppLocale } from "@/lib/i18n";
import { interfaceText } from "@/components/layout/workspace-routes";

// Match only known server explanations. Preserve source names, free text and archive bytes.
type Translation = [string, string, string, string, string];
const rows: Translation[] = [
  ["按预设语言权重计算的改善达到换用幅度", "The gain met the switch threshold using the predeclared language weights", "按預設語言權重計算的改善達到換用幅度", "미리 정한 언어 가중치를 적용한 개선 폭이 교체 기준을 충족했습니다", "設定した言語別の重みで改善幅が切替基準に達しました"],
  ["同场景仍有未标注语言的私题", "Tag the remaining private tasks in this scenario", "同場景仍有未標注語言的私題", "같은 시나리오에 언어를 지정하지 않은 비공개 문제가 있습니다", "同じシナリオに言語未設定の非公開問題があります"],
  ["权重不符", "Language weight mismatch", "權重不符", "가중치가 다릅니다", "重みが一致しません"],
  ["补齐该语言的有效配对", "Complete comparable pairs for this language", "補齊該語言的有效配對", "이 언어의 유효한 쌍을 추가하세요", "この言語の有効なペアを追加してください"],
  ["请分场景查看规则与偏好成绩", "Review objective and preference-only languages in separate scenarios", "請分場景檢視規則與偏好成績", "규칙 점수와 선호도 점수는 시나리오를 나눠 확인하세요", "ルール採点と好みの評価を別のシナリオで確認してください"],
  ["多语权重仅用于本批比较", "Use pack scope for comparisons with language weights", "多語權重僅用於本批比較", "언어 가중치는 이번 비교에만 적용됩니다", "言語別の重みは今回の比較にのみ適用します"],
  ["日期或小数缺少地区依据，请人工核实", "Verify regional dates or decimals manually. No region was specified.", "日期或小數缺少地區依據，請人工覈實", "지역 설정이 없습니다. 날짜와 소수점을 직접 확인하세요", "日付や小数の地域設定がありません。手動で確認してください"],
  ["模板文件不同", "Template files differ", "範本檔案不同", "템플릿 파일이 다릅니다", "テンプレートファイルが異なります"],
  ["同一基座及修订未核实", "Base model or revision not verified", "同一基座及修訂未覈實", "기본 모델과 리비전 일치 여부를 확인할 수 없습니다", "同じベースモデルとリビジョンか確認できません"],
  ["推理服务不同或未知", "Inference service differs or is unknown", "推理服務不同或未知", "추론 서비스가 다르거나 확인되지 않았습니다", "推論サービスが異なるか不明です"],
  ["没有两份不同的挂载配置", "Two distinct adapter configurations required", "沒有兩份不同的掛載設定", "서로 다른 로드 설정 두 개가 필요합니다", "異なる2つの読み込み設定が必要です"],
  ["实际挂载或适配器摘要未核实", "Loaded adapter or digest unverified", "實際掛載或轉接器摘要未覈實", "실제 로드 상태 또는 어댑터 해시를 확인할 수 없습니다", "読み込み状態またはアダプターのダイジェストを確認できません"],
  ["实际量化不同或未知", "Quantization differs or is unknown", "實際量化不同或未知", "실제 양자화 방식이 다르거나 확인되지 않았습니다", "量子化方式が異なるか不明です"],
  ["运行环境不同或未知", "Runtime differs or is unknown", "執行環境不同或未知", "실행 환경이 다르거나 확인되지 않았습니다", "実行環境が異なるか不明です"],
  ["同一题的实际输入长度不同", "Input lengths differ", "同一題的實際輸入長度不同", "같은 문제의 입력 길이가 다릅니다", "同じ問題の入力長が異なります"],
  ["答卷身份未核实", "Unverified answer identity", "答卷身份未覈實", "답변의 식별 정보를 확인할 수 없습니다", "回答の識別情報を確認できません"],
  ["运行期间引擎指纹变化", "Engine changed during the run", "執行期間引擎指紋變化", "실행 중 엔진 지문이 변경되었습니다", "実行中にエンジンの識別情報が変わりました"],
  ["两侧实际模板不同或仅有一侧可核实", "Different or unverified runtime templates", "兩側實際範本不同或僅有一側可覈實", "템플릿이 다르거나 한쪽만 확인할 수 있습니다", "テンプレートが異なるか片側しか確認できません"],
  ["输出上限不同或仅有一侧可核实", "Different or unverified output limits", "輸出上限不同或僅有一側可覈實", "출력 한도가 다르거나 한쪽만 확인할 수 있습니다", "出力上限が異なるか片側しか確認できません"],
  ["实际基座与冻结修订不一致", "Served base differs from the frozen revision", "實際基座與凍結修訂不一致", "기본 모델이 고정한 리비전과 다릅니다", "ベースモデルが固定したリビジョンと異なります"],
  ["运行期间实际模板变化", "Runtime template changed during the run", "執行期間實際範本變化", "실행 중 템플릿이 변경되었습니다", "実行中にテンプレートが変わりました"],
  ["公开选择题只用于检查各语言的表现，请另用独立私题验证 LoRA 收益", "Confirm LoRA gains on independent private tasks. Public choices are diagnostic only", "公開選擇題只用於檢查各語言的表現，請另用獨立私題驗證 LoRA 收益", "공개 객관식 문제는 언어별 확인용입니다. LoRA 효과는 별도의 비공개 문제로 검증하세요", "公開の選択問題は言語別の確認用です。LoRA の効果は別の非公開問題で検証してください"],
  ["存在只检查格式的题，请补充预期业务值后再比较 LoRA", "Some tasks check format only. Add expected values before comparing adapters", "存在只檢查格式的題，請補充預期業務值後再比較 LoRA", "형식만 검사하는 문제가 있습니다. 기댓값을 추가한 뒤 LoRA를 비교하세요", "書式だけを確認する問題があります。期待値を指定してから LoRA を比較してください"],
  ["缺少可按相同规则复算的完整原答，请核对 LoRA 两侧的逐题结果", "Complete answers cannot be replayed under the same rules. Check each side", "缺少可按相同規則復算的完整原答，請核對 LoRA 兩側的逐題結果", "같은 규칙으로 재채점할 전체 답변이 없습니다. 양쪽의 문제별 결과를 확인하세요", "同じルールで再採点できる完全な回答がありません。両側の問題別結果を確認してください"],
  ["候选只通过格式检查，没有一题业务值已确认正确", "The candidate passed format checks only. No field values were verified as correct", "候選只通過格式檢查，沒有一題業務值已確認正確", "후보가 형식 검사만 통과했으며 실제 값이 맞는 것으로 확인된 문제는 없습니다", "候補は書式のみ合格し、内容の正しさを確認できた問題はありません"],
  ["候选仅修复了格式，未增加业务值正确的样本，请单独核对格式要求", "Only formatting improved. No additional answers had correct field values", "候選僅修復了格式，未增加業務值正確的樣本，請單獨核對格式要求", "형식만 개선되어 값이 맞는 답변은 늘지 않았습니다. 형식 요구 사항을 따로 확인하세요", "候補で改善したのは書式のみです。正しい値は増えていません。書式要件を別途確認してください"],
  ["若仅凭速度或内存收益换用 LoRA，须先设定可接受的质量退让，再比较实测收益", "Set an acceptable quality loss before switching adapters for speed or memory alone", "若僅憑速度或記憶體收益換用 LoRA，須先設定可接受的品質退讓，再比較實測收益", "속도나 메모리만으로 LoRA를 바꾸려면 허용할 품질 저하를 먼저 정하고 실측 결과를 비교하세요", "速度やメモリを理由に LoRA を切り替える場合は、許容できる品質低下を先に設定してください"],
  ["公开题展示当前题单的表现", "Public tasks describe this sample only", "公開題展示當前題單的表現", "공개 문제 결과는 이번 문제 세트에만 해당합니다", "公開問題の結果は今回の問題セットに限られます"],
  ["请用自己的任务确认能否换用", "Confirm with your own tasks before switching", "請用自己的工作確認能否換用", "직접 사용하는 작업으로 교체 여부를 확인하세요", "自分のタスクで切替の可否を確認してください"],
  ["先补足覆盖或运行证据", "Check source coverage and runtime evidence first", "先補足涵蓋範圍或執行證據", "먼저 평가 범위나 실행 기록을 보완하세요", "まず対象範囲と実行記録を補ってください"],
  ["两个配置各自触发了本场景的硬门槛", "Both configurations breached a requirement for this scenario", "兩個設定各自觸發了本場景的必要門檻", "두 설정 모두 이 시나리오의 필수 조건을 충족하지 못했습니다", "どちらの設定もこのシナリオの必須条件を満たしません"],
  ["候选触发硬门槛，保留当前配置", "The candidate breached a requirement. Keep the current configuration", "候選觸發必要門檻，保留當前設定", "후보가 필수 조건을 충족하지 못했습니다. 현재 설정을 유지하세요", "候補は必須条件を満たしません。現在の設定を維持してください"],
  ["候选触发硬门槛，基线的对照证据仍有缺口", "The candidate breached a requirement. The baseline is not fully verified", "候選觸發必要門檻，基準的對照證據仍有缺口", "후보가 필수 조건을 충족하지 못했고 현재 설정의 비교 근거도 부족합니다", "候補は必須条件を満たさず、現行設定の比較記録も不足しています"],
  ["所有纳入判定的答卷，两边均未通过或本人均不接受", "Neither configuration passed or was preferred on any included task", "所有納入判定的答卷，兩邊均未通過或本人均不接受", "평가에 포함된 모든 답변에서 양쪽 모두 불합격하거나 선택받지 못했습니다", "採点対象の全回答で、どちらも不合格か選ばれませんでした"],
  ["候选未达到本批新材料的严格通过率底线", "The candidate fell below the minimum strict pass rate on new material", "候選未達到本批新材料的嚴格通過率底線", "후보가 새 자료의 엄격한 최소 통과율에 미달했습니다", "候補が新しい問題の最低厳格合格率を下回りました"],
  ["候选在新材料上的质量退步超过允许范围", "Quality on new material fell more than allowed", "候選在新材料上的品質退步超過允許範圍", "새 자료에서 품질 저하가 허용 범위를 넘었습니다", "新しい問題での品質低下が許容範囲を超えました"],
  ["当前配置也有已证实的硬性失败，暂时无法推荐任一配置", "The baseline also failed a hard requirement. Neither can be recommended", "當前設定也有已證實的硬性失敗，暫時無法推薦任一設定", "현재 설정도 필수 조건을 충족하지 못해 어느 쪽도 권장할 수 없습니다", "現行設定も必須条件を満たさないため、どちらも推奨できません"],
  ["独立来源的差异区间仍跨过换用门槛，无法确认后续任务也会改善", "The interval crosses the switch threshold. Improvement on future tasks remains uncertain", "獨立來源的差異區間仍跨過換用門檻，無法確認後續工作也會改善", "독립 출처 간 차이 구간이 교체 기준에 걸쳐 있어 향후 작업의 개선 여부를 확인할 수 없습니다", "独立した出典間の差の区間が切替基準をまたいでおり、今後も改善するかは不明です"],
  ["保留本次结果。如需继续验证，请另备未参与选优的独立材料并重新冻结计划", "Save this result. For the next check, freeze a plan with new independent material", "保留本次結果。如需繼續驗證，請另備未參與選優的獨立材料並重新凍結計劃", "이번 결과를 보관하세요. 추가 검증에는 후보 선택에 쓰지 않은 독립 자료로 계획을 다시 고정하세요", "今回の結果は保存してください。追加検証には選定に使っていない独立した資料で新たに計画を固定してください"],
  ["当前配置也未通过硬性要求", "The baseline also breached a requirement", "當前設定也未通過硬性要求", "현재 설정도 필수 조건을 충족하지 못했습니다", "現行設定も必須条件を満たしません"],
  ["当前配置不达标，候选通过关键要求、质量底线和覆盖检查", "The baseline missed a requirement. The candidate met the quality, coverage and task requirements", "當前設定不達標，候選通過關鍵要求、品質底線和涵蓋範圍檢查", "현재 설정은 미달했지만 후보는 필수 조건과 최소 품질, 평가 범위를 충족했습니다", "現行設定は不合格です。候補は必須条件、最低品質、対象範囲を満たしました"],
  ["当前配置不达标，候选也未能确认所需改善", "The baseline missed a requirement. The candidate has not demonstrated the required gain", "當前設定不達標，候選也未能確認所需改善", "현재 설정은 미달했고 후보도 필요한 개선을 입증하지 못했습니다", "現行設定は不合格で、候補にも必要な改善を確認できません"],
  ["来源等权改善达到预设幅度", "The average gain across equally weighted sources met the threshold", "來源等權改善達到預設幅度", "출처별 가중치를 동일하게 적용한 개선 폭이 기준을 충족했습니다", "出典を均等に重み付けした改善幅が基準に達しました"],
  ["已测差异未达到预设的换用幅度", "The measured difference fell short of the switch threshold", "已測差異未達到預設的換用幅度", "실측 차이가 교체 기준에 미달했습니다", "実測差が切替基準に達していません"],
  ["去掉标出的任一完整来源，换用判断都会翻转", "Removing any highlighted source in full would reverse the decision", "去掉標出的任一完整來源，換用判斷都會翻轉", "표시된 출처 중 하나라도 통째로 제외하면 판단이 뒤집힙니다", "表示した出典のどれか1つを除くと判断が逆転します"],
  ["去掉部分来源后会缺少覆盖，代表题只说明差异", "Removing certain sources would break coverage. Examples illustrate differences only", "去掉部分來源後會缺少涵蓋範圍，代表題只說明差異", "일부 출처를 빼면 평가 범위가 부족해집니다. 대표 문제는 차이만 보여 줍니다", "一部の出典を除くと対象範囲が不足します。代表例は差を示すためのものです"],
  ["列出贡献最大的来源代表题", "Examples show sources with the largest contributions", "列出貢獻最大的來源代表題", "기여도가 가장 큰 출처의 대표 문제입니다", "寄与の大きい出典の代表例です"],
  ["当前配置已有硬性失败，候选是否达标仍需补证", "The baseline breached a requirement. More evidence is needed for the candidate", "當前設定已有硬性失敗，候選是否達標仍需補證", "현재 설정은 필수 조건을 충족하지 못했습니다. 후보를 판단하려면 근거가 더 필요합니다", "現行設定は必須条件を満たしません。候補の確認には追加の記録が必要です"],
  ["缺本人偏好票，请盲评已保存的完整原答", "Review complete answers anonymously before deciding", "缺少個人偏好票，請盲評已儲存的完整原答", "저장된 전체 답변을 블라인드 평가하세요", "保存済みの全回答を匿名で評価してください"],
  ["独立确认只适用于有确定判分规则的新材料，请单独查看偏好票", "Confirmation requires new rule-based tasks. Review preference votes separately", "獨立確認只適用於有確定判分規則的新材料，請單獨檢視偏好票", "명확한 채점 규칙이 있는 새 자료만 독립 검증할 수 있습니다. 선호도 투표를 따로 확인하세요", "独立検証は明確なルールのある新しい問題が対象です。好みの投票は別に確認してください"],
  ["最低严格通过率需要可核实的规则判分", "A minimum pass rate requires verified rule grades", "最低嚴格通過率需要可覈實的規則判分", "엄격한 최소 통과율에는 검증 가능한 규칙 채점이 필요합니다", "最低厳格合格率には検証可能なルール採点が必要です"],
  ["使用冻结的分层留出题确认快筛结果", "Confirm this quick check using a frozen stratified holdout", "使用凍結的分層留出題確認快篩結果", "미리 고정한 층화 검증 문제로 빠른 평가 결과를 확인하세요", "固定した層別保留問題で簡易評価の結果を確認してください"],
  ["补测独立材料", "Test independent material", "補測獨立材料", "독립 자료로 추가 검사하세요", "独立した資料で追加検証してください"],
  ["补测独立留出材料", "Test independent holdout material", "補測獨立留出材料", "별도로 남겨 둔 독립 자료로 추가 검사하세요", "未使用の独立した資料で追加検証してください"],
  ["有关键题未纳入本次计划", "Required tasks were excluded from this plan", "有關鍵題未納入本次計劃", "계획에 빠진 필수 문제가 있습니다", "計画に含まれない必須問題があります"],
  ["关键题仍待核实", "Required task still unverified", "關鍵題仍待覈實", "확인이 필요한 필수 문제가 있습니다", "必須問題が未確認です"],
  ["基座仓库没有固定到同一修订，仅显示配置实测，暂不可归因于量化", "Unpinned base revision. Differences cannot be attributed to quantization", "基座儲存庫沒有固定到同一修訂，僅顯示設定實測，暫不可歸因於量化", "기본 리비전이 동일하게 고정되지 않아 차이를 양자화 효과로 볼 수 없습니다", "ベースのリビジョンが固定されていないため、量子化による差と判断できません"],
  ["配置身份缺失、重复或已变更", "Missing, duplicate or changed configuration identity", "設定身份缺失、重復或已變更", "설정 식별 정보가 누락, 중복 또는 변경되었습니다", "設定の識別情報が欠落、重複または変更されています"],
  ["两侧都缺答卷", "Both answers missing", "兩側都缺答卷", "양쪽 답변이 없습니다", "両方の回答がありません"],
  ["缺基线答卷", "Missing baseline answer", "缺基準答卷", "기존 답변이 없습니다", "現行の回答がありません"],
  ["缺候选答卷", "Missing candidate answer", "缺候選答卷", "후보 답변이 없습니다", "候補の回答がありません"],
  ["存在跳过的调用", "Skipped request", "存在跳過的呼叫", "건너뛴 요청이 있습니다", "スキップしたリクエストがあります"],
  ["存在未完成的推理调用", "Incomplete inference request", "存在未完成的推理呼叫", "완료되지 않은 추론 요청이 있습니다", "未完了の推論リクエストがあります"],
  ["实际返回模型未知或与请求不符", "Served model unverified or different from request", "實際返回模型未知或與請求不符", "응답 모델이 확인되지 않거나 요청과 다릅니다", "応答モデルが不明か指定と異なります"],
  ["实际上下文未确认、被缩窗或两侧不同", "Context size is unknown, reduced or different", "實際上下文未確認、被縮窗或兩側不同", "컨텍스트 길이가 미확인, 축소 또는 불일치 상태입니다", "コンテキスト長が不明、縮小または不一致です"],
  ["实际思考模式未知或条件不同", "Thinking mode is unknown or different", "實際思考模式未知或條件不同", "사고 모드가 확인되지 않거나 설정이 다릅니다", "思考モードが不明か設定が異なります"],
  ["输出预算未知或不同", "Output budget is unknown or different", "輸出額度未知或不同", "출력 예산이 확인되지 않거나 다릅니다", "出力予算が不明か異なります"],
  ["输出被截断，缺少完整答卷", "Truncated output", "輸出被截斷，缺少完整答卷", "출력이 잘렸습니다", "出力が途中で切れています"],
  ["输出上限与运行时回执不符", "Effective output limit differs from request", "輸出上限與執行時回執不符", "출력 한도가 실행 기록과 다릅니다", "出力上限が実行記録と異なります"],
  ["量化对照的实测模板不同或仅有单侧回执", "Different or unverified templates for quantization comparison", "量化對照的實測範本不同或僅有單側回執", "양자화 비교 템플릿이 다르거나 한쪽 기록만 있습니다", "量子化比較のテンプレートが異なるか片側の記録しかありません"],
  ["实际输入 token 数缺失", "Missing input token count", "實際輸入 token 數缺失", "입력 토큰 수가 없습니다", "入力トークン数がありません"],
  ["实际输入已被截断", "Truncated input", "實際輸入已被截斷", "입력이 잘렸습니다", "入力が途中で切れています"],
  ["模板与实跑输入计数不同，需复查", "Review the difference between rendered and reported input counts", "範本與實跑輸入計數不同，需複查", "템플릿 적용 후 입력량과 실행 기록이 다릅니다. 확인하세요.", "テンプレート適用後と実行時の入力数が異なります。要確認"],
  ["实际输入与输出预算超过已确认窗口", "Input plus output budget exceeds the verified context", "實際輸入與輸出額度超過已確認窗口", "입력과 출력 예산의 합계가 확인된 컨텍스트 한도를 초과합니다", "入力と出力予算の合計が確認済みのコンテキスト長を超えます"],
  ["量化或制品版本未经确认", "Unverified quantization or artifact revision", "量化或製品版本未經確認", "양자화 또는 결과물 버전이 확인되지 않았습니다", "量子化または成果物の版が未確認です"],
  ["同基座与两份不同的实际量化制品尚未确认", "Same base and two distinct quantizations required", "同基座與兩份不同的實際量化製品尚未確認", "동일한 기본 모델과 서로 다른 양자화 버전 두 개를 확인하세요", "同じベースと異なる2つの量子化版を確認してください"],
  ["两侧实际输入长度不同，无法单独判断量化影响", "Different input lengths prevent attribution to quantization", "兩側實際輸入長度不同，無法單獨判斷量化影響", "입력 길이가 달라 양자화 효과를 분리할 수 없습니다", "入力長が異なるため量子化の影響を切り分けられません"],
  ["基座与实际适配器尚未确认", "Unverified base model or adapter", "基座與實際轉接器尚未確認", "기본 모델과 실제 어댑터가 확인되지 않았습니다", "ベースと実際のアダプターが未確認です"],
  ["同一题同一轮存在重复答卷", "Duplicate answer for the same item and round", "同一題同一輪存在重復答卷", "같은 문제와 회차에 중복 답변이 있습니다", "同じ問題とラウンドに回答が重複しています"],
  ["题面、来源、场景或轮次与冻结清单不符", "Task, source, scenario or round differs from the frozen plan", "題面、來源、場景或輪次與凍結清單不符", "문제, 출처, 시나리오 또는 회차가 고정된 계획과 다릅니다", "問題、出典、シナリオまたはラウンドが固定した計画と異なります"],
  ["运行配置与冻结清单不符", "Runtime settings differ from the frozen plan", "執行設定與凍結清單不符", "실행 설정이 고정된 계획과 다릅니다", "実行設定が固定した計画と異なります"],
  ["判分规则与冻结清单不符", "Scoring rule differs from the frozen plan", "判分規則與凍結清單不符", "채점 규칙이 고정된 계획과 다릅니다", "採点ルールが固定した計画と異なります"],
  ["来源未分组", "Missing source group", "來源未分組", "출처가 그룹화되지 않았습니다", "出典がグループ化されていません"],
  ["网关无法加载 mlx_lm。请核对网关使用的 Python 环境，修复依赖后重新启动。", "The gateway cannot import mlx_lm. Check its Python environment, repair dependencies and restart the gateway.", "閘道無法載入 mlx_lm。請檢查閘道使用的 Python 環境，修復相依套件後重新啟動。", "게이트웨이가 mlx_lm을 불러오지 못했습니다. Python 환경과 의존성을 확인하고 다시 시작하세요.", "ゲートウェイが mlx_lm を読み込めません。Python 環境と依存関係を確認し、ゲートウェイを再起動してください。"],
  ["JSON 原答、判分结果或版本不一致", "Cannot verify the JSON answer, grade or scorer version", "JSON 原答、評分結果或版本不一致", "JSON 원문, 채점 결과 또는 버전을 확인할 수 없습니다", "JSON の元の回答、採点結果またはバージョンが一致しません"],
  ["请求是否完成尚未核实", "Request completion is unconfirmed", "請求是否完成尚未確認", "요청 완료 여부가 확인되지 않았습니다", "リクエスト完了は未確認です"],
  ["选择题原答和判分版本不一致", "Recorded choice grade does not match the original answer or scoring version", "選擇題原答和判分版本不一致", "객관식 원본 답변과 채점 버전이 일치하지 않습니다", "選択問題の元の回答と採点バージョンが一致しません"],
  ["两侧规则版本不一致", "Different scoring rules", "兩側規則版本不一致", "양쪽 규칙 버전이 다릅니다", "両側のルールの版が異なります"],
  ["缺本人偏好票或完整原答", "Missing vote or incomplete answer", "缺少個人偏好票或完整原答", "선호도 투표 또는 전체 답변이 없습니다", "好みの投票または完全な回答がありません"],
  ["缺逐题规则判分", "Missing rule grade", "缺逐題規則判分", "문제별 규칙 채점이 없습니다", "問題ごとのルール採点がありません"],
  ["缺成对总耗时", "Missing paired timing", "缺成對總耗時", "쌍의 총 소요 시간이 없습니다", "ペアの合計時間がありません"],
  ["缺实测 MLX 峰值内存", "Missing MLX peak memory", "缺實測 MLX 峰值記憶體", "실측 MLX 최대 메모리가 없습니다", "MLX のピークメモリ実測値がありません"],
  ["换边后改选", "Preference reversed after swap", "換邊後改選", "위치를 바꾼 후 선택이 바뀌었습니다", "左右入れ替え後に選択が変わりました"],
  ["人评与裁判不同", "Judge disagreement", "人評與裁判不同", "사람과 평가 모델의 판단이 다릅니다", "人と判定モデルの評価が異なります"],
  ["裁判放过事实错误", "Judge accepted a factual error", "裁判放過事實錯誤", "평가 모델이 사실 오류를 놓쳤습니다", "判定モデルが事実誤認を見逃しました"],
];
const probes: Translation[] = [
  ["缺少本次答卷", "Answer missing", "缺少本次答卷", "답변 누락", "回答なし"],
  ["推理未完成", "Inference incomplete", "推理未完成", "추론 미완료", "推論未完了"],
  ["输入被截短", "Input truncated", "輸入被截短", "입력 잘림", "入力が途中で切れました"],
  ["输出达到上限", "Output limit reached", "輸出達到上限", "출력 한도 도달", "出力上限に到達"],
  ["有效窗口未知", "Effective context unknown", "有效窗口未知", "실제 컨텍스트 길이 미확인", "実際のコンテキスト長が不明です"],
  ["有效窗口小于请求", "Context shorter than requested", "有效窗口小於請求", "실제 컨텍스트가 요청보다 짧음", "実際のコンテキストが指定より短くなっています"],
  ["全文送达未核实", "Full input delivery unverified", "全文送達未覈實", "전체 입력 전달 미확인", "入力全文の到達を確認できません"],
  ["输出停止原因未知", "Unknown stop reason", "輸出停止原因未知", "출력 종료 사유 미확인", "出力の停止理由が不明です"],
];
const phrases = new Map([...rows,...probes].map(row => [row[0], row]));

export function explanation(text: string, en: boolean, locale?: AppLocale): string {
  const lang = locale ?? (en ? "en" : "zh-CN");
  if (lang === "zh-CN") return text;
  const ui = interfaceText(lang);
  const split = text.lastIndexOf(" · ");
  const prefix = split < 0 ? "" : text.slice(0, split + 3);
  const reason = text.slice(prefix.length);
  const match = /^再补 (\d+) 个可判分的独立来源$/.exec(reason);
  if (match) return prefix + ui("还需独立来源","Additional independent sources needed","需補充可評分的獨立來源","추가로 필요한 독립 출처","追加で必要な独立した出典") + " · " + match[1];
  const lora = "无法单独归因于 LoRA。请核对";
  if (reason.startsWith(lora)) {
    const detail = reason.slice(lora.length);
    const row = phrases.get(detail);
    return prefix + ui("无法单独归因于 LoRA。请核对","LoRA attribution unavailable. ","無法單獨歸因於 LoRA。請核對","LoRA 효과를 분리할 수 없습니다. ","LoRA の影響を切り分けられません。") + (row ? ui(...row) : detail);
  }
  const known = phrases.get(reason);
  if (known) {
    const side = prefix === "基线 · " && probes.includes(known)
      ? ui("基线", "Baseline", "基準", "기존", "現行") + " · "
      : prefix === "候选 · " && probes.includes(known)
        ? ui("候选", "Candidate", "候選", "후보", "候補") + " · " : prefix;
    return side + ui(...known);
  }
  const chunks = reason.split("。").filter(Boolean).map(chunk => phrases.get(chunk));
  if (!chunks.length || !chunks.every(row => row !== undefined)) return text;
  const dot = lang === "en" || lang === "ko";
  return prefix + chunks.map(row => ui(...row)).join(dot ? ". " : "。") + (dot ? "." : "。");
}
