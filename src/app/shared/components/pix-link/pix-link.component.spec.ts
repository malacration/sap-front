import { PixLinkComponent } from './pix-link.component';

describe('PixLinkComponent - tempo que falta', () => {
  const abrir = (faltam: number) => {
    const d = btoa(JSON.stringify({ qrCode: 'qr', vencimento: new Date(Date.now() + faltam).toISOString() }));
    const c = new PixLinkComponent({ snapshot: { queryParamMap: { get: () => d } } } as any); c.ngOnInit(); c.ngOnDestroy(); return c;
  };
  const H = 3600000;
  beforeEach(() => { jasmine.clock().install(); jasmine.clock().mockDate(new Date('2026-12-28T12:00:00Z')); });
  afterEach(() => jasmine.clock().uninstall());

  it('conta em dias quando falta mais de um dia', () => {
    expect(abrir(176 * H + 18 * 60000 + 42000).countdown).toBe('7 dias, 08:18:42'); expect(abrir(24 * H).countdown).toBe('1 dia, 00:00:00');
    expect(abrir(24 * H - 1000).countdown).toBe('23:59:59'); expect(abrir(5 * 60000).countdown).toBe('05:00');
  });
  it('só avisa que está acabando no último minuto', () => {
    expect([25 * H, 2 * H, 61000].map(it => abrir(it).acabando)).toEqual([false, false, false]);
    expect(abrir(60000).acabando).toBeTrue(); expect(abrir(-1).expirado).toBeTrue();
  });
});
