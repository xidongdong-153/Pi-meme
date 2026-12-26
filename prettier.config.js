module.exports = {
  arrowParens: 'always',
  endOfLine: 'lf',
  printWidth: 120,
  semi: false,
  singleQuote: true,
  tabWidth: 2,
  trailingComma: 'all',
  useTabs: false,
  overrides: [
    {
      files: '.impeccable/surfaces/*.md',
      options: {
        singleQuote: false,
        printWidth: 200,
      },
    },
  ],
}
