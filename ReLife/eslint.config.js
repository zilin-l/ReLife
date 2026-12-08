// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');
const firebaseRulesPlugin = require('@firebase/eslint-plugin-security-rules').default;

module.exports = defineConfig([
  {
    ignores: ['dist/**/*', '../ReLife/dist/**/*'],
  },
  expoConfig,
  firebaseRulesPlugin.configs['flat/recommended'],
]);
