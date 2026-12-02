import js from '@eslint/js';
import globals from 'globals';
import i18next from 'eslint-plugin-i18next';

export default [
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      'public/**',
      'scripts/**',
      'src/i18n/**',
      'src/utils/prescriptionPdf.js',
      'src/utils/clinicalSummaryPdf.js',
      'src/components/Navbar.jsx',
      'src/components/DemoAccountSwitcher.jsx'
    ]
  },
  {
    files: ['src/**/*.{js,jsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      parserOptions: {
        ecmaFeatures: { jsx: true }
      },
      globals: {
        ...globals.browser,
        ...globals.es2022
      }
    },
    plugins: {
      i18next
    },
    rules: {
      ...js.configs.recommended.rules,
      'no-unused-vars': 'off',
      'no-empty': 'off',
      'i18next/no-literal-string': [
        'error',
        {
          framework: 'react',
          mode: 'jsx-text-only',
          'jsx-attributes': {
            include: ['placeholder', 'aria-label', 'title', 'alt']
          },
          words: {
            exclude: [
              '[0-9!-/:-@\\[-`{-~]+',
              '[A-Z_-]+',
              '^MediBridge$',
              '^Medi$',
              '^Bridge$',
              '^(ICU|MRI|CT|OPD|ECG|SpO2|108|112|ABHA|ABDM|DPDP|WebRTC|PDF|CSV|API|OTP|PM-JAY|CMCHIS|UHID|KMCH|PSG)$'
            ]
          },
          callees: {
            exclude: ['i18n(ext)?', 't', 'translateTerm', 'require', 'console\\..*', 'addEventListener', 'removeEventListener']
          }
        }
      ]
    }
  }
];
