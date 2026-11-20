import { ESTADOS_ENTRADA, type EstadoEntrada } from '../../src/domain/entities/Negocio';
import {
  ROLES_A_NOTIFICAR,
  ROLES_POR_DESTINO,
  RUTA_A_ESTADO,
  esEstadoEntrada,
  siguienteEstado,
  transicionValida,
} from '../../src/domain/maquinaEstados';

describe('Máquina de estados de EntradaConsignacion', () => {
  it('avanza en orden: En_Anden → Pesada_Aprobada → En_Venta_Bodega → Vendida_Total → Liquidada', () => {
    const recorrido: EstadoEntrada[] = ['En_Anden'];
    let actual: EstadoEntrada | null = 'En_Anden';
    while (actual && (actual = siguienteEstado(actual))) recorrido.push(actual);
    expect(recorrido).toEqual([...ESTADOS_ENTRADA]);
  });

  it('Liquidada_Productor es un estado final', () => {
    expect(siguienteEstado('Liquidada_Productor')).toBeNull();
  });

  it('solo acepta la transición al estado inmediato siguiente', () => {
    for (const origen of ESTADOS_ENTRADA) {
      for (const destino of ESTADOS_ENTRADA) {
        const esperado = siguienteEstado(origen) === destino;
        expect(transicionValida(origen, destino)).toBe(esperado);
      }
    }
  });

  it('rechaza saltos, retrocesos y repetir el mismo estado', () => {
    expect(transicionValida('En_Anden', 'Vendida_Total')).toBe(false);
    expect(transicionValida('Vendida_Total', 'En_Venta_Bodega')).toBe(false);
    expect(transicionValida('Pesada_Aprobada', 'Pesada_Aprobada')).toBe(false);
  });

  it('cada ruta de la API apunta a un estado válido y todos tienen roles definidos', () => {
    expect(Object.values(RUTA_A_ESTADO).sort()).toEqual([...ESTADOS_ENTRADA].sort());
    for (const estado of ESTADOS_ENTRADA) {
      expect(ROLES_POR_DESTINO[estado]).toContain('administrador_bodega');
      expect(ROLES_POR_DESTINO[estado]).not.toContain('productor');
      expect(ROLES_A_NOTIFICAR[estado].length).toBeGreaterThan(0);
    }
  });

  it('esEstadoEntrada distingue estados válidos de texto cualquiera', () => {
    expect(esEstadoEntrada('Vendida_Total')).toBe(true);
    expect(esEstadoEntrada('CONFIRMADO')).toBe(false);
    expect(esEstadoEntrada(42)).toBe(false);
  });
});
