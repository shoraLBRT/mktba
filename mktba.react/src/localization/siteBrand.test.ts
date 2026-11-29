import { describe, expect, it } from 'vitest';
import { applySiteBrand, siteBrandFor } from './siteBrand';

const brand = {
  name: 'mktba',
  shortName: 'mk',
  description: 'словарное описание',
  documentTitle: 'mktba — исламская wiki',
  sidebarCaption: 'mktba — исламская wiki',
  adminLoginDescription: 'вход',
};

describe('site brand (A-08)', () => {
  it('given no settings, when applied, then keeps the dictionary brand as it is', () => {
    expect(applySiteBrand(brand, siteBrandFor({ name: null, descriptions: {} }, 'ru'))).toBe(brand);
  });

  it('given a name and the page language description, when applied, then replaces the name in every text', () => {
    const override = siteBrandFor({ name: ' Тест ', descriptions: { ru: 'Описание', en: 'Description' } }, 'en');

    expect(applySiteBrand(brand, override)).toEqual({
      ...brand,
      name: 'Тест',
      shortName: 'Те',
      description: 'Description',
      documentTitle: 'Тест — исламская wiki',
      sidebarCaption: 'Тест — исламская wiki',
    });
  });

  it('given only a description of another language, when applied, then keeps the dictionary brand', () => {
    expect(applySiteBrand(brand, siteBrandFor({ name: null, descriptions: { en: 'Description' } }, 'ru'))).toBe(brand);
  });
});
