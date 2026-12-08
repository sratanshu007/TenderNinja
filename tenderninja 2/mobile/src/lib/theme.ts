export const colors = {
  navy: '#0B1530',
  navy2: '#1B2C5A',
  saffron: '#F4A300',
  saffronSoft: '#FFF4DC',
  green: '#1E9E5A',
  greenSoft: '#E5F6EC',
  amber: '#C77D00',
  amberSoft: '#FFF1D6',
  red: '#D64545',
  redSoft: '#FDECEC',
  bg: '#F3F5FA',
  card: '#FFFFFF',
  text: '#0F1B2D',
  sub: '#5B6B82',
  border: '#E3E8F0',
  white: '#FFFFFF',
};

export const radius = { sm: 10, md: 14, lg: 20, xl: 28 };
export const space = (n: number) => n * 4;

export const shadow = {
  shadowColor: '#0B1530',
  shadowOpacity: 0.07,
  shadowRadius: 18,
  shadowOffset: { width: 0, height: 4 },
  elevation: 3,
};

export const font = {
  h1: { fontSize: 28, fontWeight: '800' as const, color: colors.text, letterSpacing: -0.5 },
  h2: { fontSize: 20, fontWeight: '700' as const, color: colors.text },
  h3: { fontSize: 16, fontWeight: '700' as const, color: colors.text },
  body: { fontSize: 15, color: colors.text, lineHeight: 22 },
  small: { fontSize: 13, color: colors.sub, lineHeight: 18 },
  tiny: { fontSize: 11, color: colors.sub },
};
