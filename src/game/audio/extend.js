// Chargé avant le worklet de la bibliothèque : il enregistre à sa place le même processeur, qui en plus reçoit ses états droit du worker de la
// physique (un port) et se tait sans calculer quand sa voiture est trop loin. Le son est celui de Revforge, tel quel : rien n'y est ajouté ni
// retiré.
const register = globalThis.registerProcessor;
if (register) {
  globalThis.registerProcessor = (name, Base) => register.call(globalThis, name, class extends Base {
    constructor(options) {
      super(options);
      this.active = true;
    }
    command(m) {
      if (m.type === 'port') m.port.onmessage = ({ data }) => this.command(data);
      else if (m.type === 'active') this.active = m.active;
      else super.command(m);
    }
    process(inputs, outputs) {
      return this.active ? super.process(inputs, outputs) : true;
    }
  });
}
