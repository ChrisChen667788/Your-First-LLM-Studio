export function parse(input: string, options: {
  bom: boolean;
  cast: boolean;
  columns: boolean;
  trim: boolean;
  skip_empty_lines: boolean;
  max_record_size: number;
}): string[][];
