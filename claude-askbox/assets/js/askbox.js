/**
 * Claude Ask Box — front-end behaviour.
 * Vanilla JS, no dependencies. Conversation history is kept in memory per
 * box and sent with each request so follow-up questions work.
 */
( function () {
	'use strict';

	if ( typeof cabAskbox === 'undefined' ) {
		return;
	}

	function initBox( box ) {
		var form = box.querySelector( '[data-cab-form]' );
		var input = box.querySelector( '[data-cab-input]' );
		var submit = box.querySelector( '[data-cab-submit]' );
		var messages = box.querySelector( '[data-cab-messages]' );
		var status = box.querySelector( '[data-cab-status]' );
		var history = [];
		var busy = false;

		function addMessage( role, text ) {
			var wrap = document.createElement( 'div' );
			wrap.className = 'cab-msg cab-msg--' + role;

			var label = document.createElement( 'span' );
			label.className = 'cab-msg__label';
			label.textContent = role === 'user' ? cabAskbox.i18n.you : cabAskbox.i18n.ai;

			var body = document.createElement( 'p' );
			body.className = 'cab-msg__body';
			body.textContent = text; // textContent = safe, no HTML injection

			wrap.appendChild( label );
			wrap.appendChild( body );
			messages.appendChild( wrap );
			messages.scrollTop = messages.scrollHeight;
			return body;
		}

		function setBusy( isBusy ) {
			busy = isBusy;
			submit.disabled = isBusy;
			input.disabled = isBusy;
			status.textContent = isBusy ? cabAskbox.i18n.thinking : '';
		}

		form.addEventListener( 'submit', function ( e ) {
			e.preventDefault();
			if ( busy ) {
				return;
			}

			var question = input.value.trim();
			if ( ! question ) {
				return;
			}

			addMessage( 'user', question );
			input.value = '';
			setBusy( true );

			var payload = new URLSearchParams();
			payload.append( 'action', 'cab_ask' );
			payload.append( 'nonce', cabAskbox.nonce );
			payload.append( 'question', question );
			if ( cabAskbox.historyTurns > 0 && history.length ) {
				payload.append(
					'history',
					JSON.stringify( history.slice( -2 * cabAskbox.historyTurns ) )
				);
			}

			fetch( cabAskbox.ajaxUrl, {
				method: 'POST',
				credentials: 'same-origin',
				headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
				body: payload.toString()
			} )
				.then( function ( res ) {
					return res.json().catch( function () {
						throw new Error( 'bad-json' );
					} );
				} )
				.then( function ( data ) {
					setBusy( false );
					if ( data && data.success && data.data && data.data.answer ) {
						addMessage( 'assistant', data.data.answer );
						history.push( { role: 'user', content: question } );
						history.push( { role: 'assistant', content: data.data.answer } );
					} else {
						var msg = ( data && data.data && data.data.message ) || cabAskbox.i18n.error;
						status.textContent = msg;
					}
					input.focus();
				} )
				.catch( function () {
					setBusy( false );
					status.textContent = cabAskbox.i18n.error;
				} );
		} );

		// Enter submits, Shift+Enter makes a new line.
		input.addEventListener( 'keydown', function ( e ) {
			if ( e.key === 'Enter' && ! e.shiftKey ) {
				e.preventDefault();
				form.dispatchEvent( new Event( 'submit', { cancelable: true } ) );
			}
		} );
	}

	document.querySelectorAll( '[data-cab-askbox]' ).forEach( initBox );
} )();
