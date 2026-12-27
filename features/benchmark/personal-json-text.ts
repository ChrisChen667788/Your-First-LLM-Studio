import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { FieldIssue, JsonPolicy, CheckView } from "./personal-json-check";
import type { JsonProblem } from "./personal-json-document";

export function usePersonalJsonText() {
  const t=useInterfaceText();
  const issue:Record<JsonProblem,string>={
    blank:t("请粘贴 JSON。","Paste JSON here.","請貼上 JSON。","JSON을 붙여 넣으세요.","JSON を貼り付けてください。"),
    limit:t("内容过长、层级过深或项目过多。请缩小样本。","Input exceeds the size or nesting limit. Use a smaller sample.","內容過長、層級過深或項目過多。請縮小樣本。","입력 길이, 깊이 또는 항목 수를 줄이세요.","長さ、階層、項目数を減らしてください。"),
    oversize:t("输入超限，保留了原文。请重新输入较小样本。","Input too long. Your previous text is unchanged. Enter a smaller sample.","輸入超限，已保留原文。請重新輸入較小的樣本。","입력 한도를 초과하여 이전 내용을 유지했습니다. 더 짧게 입력하세요.","入力上限を超えたため元の内容を保持しました。短い例を入力してください。"),
    syntax:t("格式有误。只保留一份 JSON。","Invalid syntax. Use a single JSON value.","格式有誤。請只保留一份 JSON。","형식 오류입니다. JSON 하나만 입력하세요.","構文エラーです。JSON は1件のみ入力してください。"),
    incomplete:t("引号或括号未闭合。请核对是否截断。","Unclosed quote or bracket. Check for a cut-off reply.","引號或括號未閉合。請確認是否遭截斷。","따옴표나 괄호가 닫히지 않았습니다. 잘린 응답인지 확인하세요.","引用符または括弧が閉じていません。途中で切れていないか確認してください。"),
    duplicate:t("同一对象内有重名字段。","Repeated key in one object.","同一物件中有重名欄位。","한 객체 내에 중복 키가 있습니다.","同じオブジェクト内に重複したキーがあります。"),
    unicode:t("有不完整的 Unicode 字符。","Incomplete Unicode character.","有不完整的 Unicode 字元。","불완전한 유니코드 문자입니다.","不完全な Unicode 文字があります。"),
    root:t("最外层须为对象或数组。","Use an object or array at the top level.","最外層須為物件或陣列。","최상위에 객체 또는 배열을 사용하세요.","最上位はオブジェクトか配列にしてください。"),
    fence:t("含代码块标记。请核对原始输出。","Code fence detected. Check the original reply.","含程式碼區塊標記。請核對原始輸出。","코드 블록 표시가 있습니다. 원본을 확인하세요.","コードブロック記号があります。元の回答を確認してください。"),
  };
  const field:Record<FieldIssue,string>={
    match:t("相符","Match","相符","일치","一致"),
    missing:t("缺少字段","Missing field","缺少欄位","필드 누락","項目なし"),
    extra:t("多余字段","Extra field","多餘欄位","추가 필드","余分な項目"),
    short:t("缺少数组项","Missing array item","缺少陣列項目","배열 항목 누락","配列要素なし"),
    long:t("多余数组项","Extra array item","多餘陣列項目","추가 배열 항목","余分な配列要素"),
    null:t("一侧为 null","One side is null","一側為 null","한쪽이 null","片方が null"),
    type:t("类型不同","Different type","型別不同","유형 다름","型が不一致"),
    value:t("值不同","Different value","值不同","값 다름","値が不一致"),
    keys:t("键顺序不同","Different key order","鍵順序不同","키 순서 다름","キーの順序が異なる"),
    notation:t("数值相同，写法不同","Same number, different notation","數值相同，寫法不同","같은 수, 다른 표기","同じ数値、異なる表記"),
    permutation:t("数组项顺序不同","Array items reordered","陣列項目順序不同","배열 순서 다름","配列の順序が異なる"),
    whitespace:t("首尾空白不同","Outer whitespace differs","前後空白不同","앞뒤 공백 다름","前後の空白が異なる"),
  };
  const policy:Record<Exclude<keyof JsonPolicy,"optional">,string>={
    extras:t("允许对象多出字段","Allow extra object fields","允許物件多出欄位","객체의 추가 필드 허용","オブジェクトの追加項目を許可"),
    arrays:t("允许数组仅改变顺序","Allow pure array reordering","允許陣列只改變順序","배열 순서 변경만 허용","配列の並べ替えのみ許可"),
    trim:t("忽略字符串首尾空白","Ignore outer whitespace in strings","忽略字串前後空白","문자열 앞뒤 공백 무시","文字列の前後の空白を無視"),
    notation:t("要求数字写法相同，包括小数位","Require the same number notation and decimal places","要求數字寫法相同，含小數位","숫자 표기와 소수 자릿수 일치 필수","数値の表記と小数桁数の一致を必須にする"),
    keys:t("要求对象键顺序相同","Require the same object key order","要求物件鍵順序相同","객체 키 순서 일치 필수","オブジェクトのキー順を固定"),
  };
  const views:Record<CheckView,string>={
    differences:t("全部差异","All differences","所有差異","모든 차이","すべての差分"),
    blocking:t("试算未通过","Fails under trial rules","試算未通過","시험 규칙 미통과","試算で不合格"),
    changed:t("判定变化","Changed by rules","判定變更","판정 변경","判定の変化"),
    all:t("全部检查项","All checks","所有檢查項目","모든 검사 항목","全検査項目"),
  };
  return { issue,field,policy,views,
    expected:t("期望结果","Expected JSON","預期結果","기대 결과","期待する JSON"),
    observed:t("模型输出","Model output","模型輸出","모델 출력","モデルの出力"),
    base:t("默认规则","Default rules","預設規則","기본 규칙","標準ルール"),
    trial:t("试算规则","Trial rules","試算規則","시험 규칙","試算ルール"),
    verdict:{
      pass:t("通过","Pass","通過","통과","合格"),
      fail:t("未通过","Fail","未通過","실패","不合格"),
      pending:t("无法判定","Undetermined","無法判定","판정 보류","判定保留"),
    } as Record<string,string>,
  };
}
