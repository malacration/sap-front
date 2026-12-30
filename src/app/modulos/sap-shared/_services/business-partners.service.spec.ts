import { of } from 'rxjs';
import { SCREEN_SHOWS_ERRORS } from '../../../interceptors/error.interceptor';
import { BusinessPartnerService } from './business-partners.service';

describe('BusinessPartnerService - leitura do cadastro', () => {
  it('só dispensa o alerta global quando a tela diz que mostra o erro', () => {
    const http = { get: jasmine.createSpy('get').and.returnValue(of({})) };
    const service = new BusinessPartnerService({ getHost: () => 'http://backend' } as any, http as any, { shouldUseOfflineData: false } as any, {} as any);
    const dispensa = () => http.get.calls.mostRecent().args[1].context.get(SCREEN_SHOWS_ERRORS);
    service.get('C1'); expect(http.get.calls.mostRecent().args[0]).toBe('http://backend/business-partners/C1'); expect(dispensa()).toBeFalse();
    service.get('C1', true); expect(dispensa()).toBeTrue();
  });
});
