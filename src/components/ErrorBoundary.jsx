import { Component } from 'react'
import { describeError, logError } from '../lib/logger.js'

// Если что-то в интерфейсе упало, вместо белого экрана показываем сообщение
export default class ErrorBoundary extends Component {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error, info) {
    const stack = info?.componentStack?.trim().split('\n').slice(0, 4).join('\n')
    logError('react', describeError(error) + (stack ? '\n' + stack : ''))
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="center">
        <div className="card">
          <h1 className="card-title">Что-то сломалось</h1>
          <p className="card-text">Ошибка записана в «Логи». Скопируй их и обнови страницу.</p>
        </div>
      </div>
    )
  }
}
