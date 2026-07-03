<?php
/**
 * Plugin Name:       Claude Ask Box
 * Plugin URI:        https://example.com/claude-askbox
 * Description:       Adds an AI-powered "Ask Box" to your site via the [claude_askbox] shortcode. Visitors ask questions and Claude answers using knowledge you train it on in the admin. Use your own Anthropic API key, or subscribe to the managed monthly plan and use ours.
 * Version:           1.0.0
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * Author:            Karl
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       claude-askbox
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'CAB_VERSION', '1.0.0' );
define( 'CAB_PLUGIN_FILE', __FILE__ );
define( 'CAB_PLUGIN_DIR', plugin_dir_path( __FILE__ ) );
define( 'CAB_PLUGIN_URL', plugin_dir_url( __FILE__ ) );

require_once CAB_PLUGIN_DIR . 'includes/class-cab-settings.php';
require_once CAB_PLUGIN_DIR . 'includes/class-cab-training.php';
require_once CAB_PLUGIN_DIR . 'includes/class-cab-skills.php';
require_once CAB_PLUGIN_DIR . 'includes/class-cab-license.php';
require_once CAB_PLUGIN_DIR . 'includes/class-cab-api.php';
require_once CAB_PLUGIN_DIR . 'includes/class-cab-ajax.php';
require_once CAB_PLUGIN_DIR . 'includes/class-cab-shortcode.php';

/**
 * Default plugin options.
 */
function cab_default_options() {
	return array(
		'api_mode'            => 'own_key',   // 'own_key' | 'managed'
		'api_key'             => '',
		'model'               => 'claude-opus-4-8',
		'max_tokens'          => 1024,
		'managed_relay_url'   => 'https://api.your-service.com/claude-askbox/v1',
		'license_key'         => '',
		'about_service'       => '',
		'custom_instructions' => '',
		'rate_limit_count'    => 10,          // requests per window per IP
		'rate_limit_window'   => 300,         // seconds
		'history_turns'       => 6,           // prior Q/A pairs sent for context
	);
}

/**
 * Get a plugin option merged over defaults.
 */
function cab_get_option( $key ) {
	$options  = get_option( 'cab_options', array() );
	$defaults = cab_default_options();
	$options  = wp_parse_args( is_array( $options ) ? $options : array(), $defaults );
	return isset( $options[ $key ] ) ? $options[ $key ] : null;
}

register_activation_hook( __FILE__, function () {
	if ( false === get_option( 'cab_options', false ) ) {
		add_option( 'cab_options', cab_default_options() );
	}
	if ( false === get_option( 'cab_skills', false ) ) {
		add_option( 'cab_skills', array() );
	}
	CAB_Training::register_post_type();
	flush_rewrite_rules();
} );

register_deactivation_hook( __FILE__, function () {
	flush_rewrite_rules();
} );

add_action( 'plugins_loaded', function () {
	new CAB_Settings();
	new CAB_Training();
	new CAB_Skills();
	new CAB_Ajax();
	new CAB_Shortcode();
} );
