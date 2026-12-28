export function FolioSymbol() {
  return <svg className="symbols" aria-hidden="true"><symbol id="folio" viewBox="0 0 128 128" fill="currentColor">
    <FolioPaths/>
  </symbol></svg>
}

export function FolioPaths() {
  return <>
    <path d="M120 28 C108 13.6 90 6 68 6 C35.1 6 9.8 28.6 7 58.25 C28.75 35 57 27.9 84 37.5 C94.5 41.23 101.5 41 111 34.36 Z"/>
    <path d="M120 100 L111 93.64 C101.5 87 94.5 86.77 84 90.5 C78.75 92.36 73 93.25 67.5 93.25 C51.5 93.25 38 83.25 38 70.25 C38 57 51 46 74.5 49 C50.9 37.75 8 56.75 8 77.75 C8 102 36 122 68 122 C90 122 108 114.4 120 100 Z"/>
  </>;
}
