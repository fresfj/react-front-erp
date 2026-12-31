import { recipes } from './recipes';
import tokensJson from '../tokens.json';

export type DesignTokens = typeof tokensJson;
export type DesignRecipes = typeof recipes;

export const tokens: DesignTokens = tokensJson;
export { recipes };