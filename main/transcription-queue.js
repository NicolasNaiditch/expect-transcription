// Un seul moteur à la fois. La bibliothèque mémorise les états pour une relance explicite après un arrêt brutal.
class TranscriptionQueue {
  constructor({ run, preferred, changed, cancel }) {
    Object.assign(this, { run, preferred, changed, cancel });
    this.pending = [];
    this.current = null;
    this.paused = false;
  }

  add(id, model = null, options = {}) {
    const existing = [this.current, ...this.pending].find(task => task?.id === id);
    if (existing) {
      if (!existing.model && model) existing.model = model;
      this.pump();
      return existing.promise;
    }
    const task = { id, model, options };
    task.promise = new Promise((resolve, reject) => Object.assign(task, { resolve, reject }));
    this.changed(task.id, 'en_attente');
    this.pending.push(task);
    this.pump();
    return task.promise;
  }

  stop(id = this.current?.id) {
    if (this.current?.id === id && this.current) {
      this.current.stop = 'arrete';
      this.cancel();
      return true;
    }
    const index = this.pending.findIndex(task => task.id === id);
    if (index < 0) return false;
    const [task] = this.pending.splice(index, 1);
    this.changed(id, 'arrete');
    task.resolve(null);
    return true;
  }

  async pause(interrupt = false) {
    this.paused = true;
    const task = this.current;
    if (!task) return;
    if (interrupt && !task.stop) {
      task.stop = 'priorite';
      this.cancel();
    }
    await task.finished;
  }

  resume() {
    this.paused = false;
    this.pump();
  }

  pump() {
    if (this.current || this.paused || !this.pending.length) return;
    const task = this.pending[0];
    const model = task.model || this.preferred();
    if (!model) {
      this.changed(task.id, 'sans_modele');
      return;
    }
    this.pending.shift();
    this.current = task;
    task.stop = null;
    task.finished = this.execute(task, model);
  }

  async execute(task, model) {
    try {
      this.changed(task.id, 'en_cours');
      const checkCancelled = () => {
        if (task.stop) throw Object.assign(new Error('Transcription arrêtée. Votre son est conservé.'), { cancelled: true });
      };
      const result = await this.run(task.id, model, task.options, checkCancelled);
      this.changed(task.id, 'termine');
      task.resolve(result);
    } catch (error) {
      if (task.stop === 'priorite' && error.cancelled) {
        this.pending.unshift(task);
        this.changed(task.id, 'en_attente');
      } else {
        this.changed(task.id, error.cancelled ? 'arrete' : 'erreur', error, model);
        if (error.cancelled) task.resolve(null);
        else task.reject(error);
      }
    } finally {
      this.current = null;
      this.pump();
    }
  }
}

module.exports = { TranscriptionQueue };
