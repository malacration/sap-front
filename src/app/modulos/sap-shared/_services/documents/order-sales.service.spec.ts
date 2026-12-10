import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ConfigService } from '../../../../core/services/config.service';
import { OrderSalesService } from './order-sales.service';

describe('OrderSalesService.getPedidosBy', () => {
  it('segue o nextLink e so conclui depois da ultima pagina', () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: ConfigService, useValue: { getHost: () => 'http://x' } }],
    });
    const http = TestBed.inject(HttpTestingController);
    let res: any[] | undefined;
    TestBed.inject(OrderSalesService).getPedidosBy(5).subscribe(r => res = r);

    http.expectOne(r => r.url === 'http://x/pedido-venda/findLoadOrders').flush({ content: [{ DocEntry: 1 }], nextLink: 'L2' });
    expect(res).toBeUndefined();
    const p2 = http.expectOne('http://x/pedido-venda/findAllLoadOrders');
    expect(p2.request.body).toBe('L2');
    p2.flush({ content: [{ DocEntry: 2 }], nextLink: '' });

    expect(res!.map(p => p.DocEntry)).toEqual([1, 2]);
    http.verify();
  });
});
